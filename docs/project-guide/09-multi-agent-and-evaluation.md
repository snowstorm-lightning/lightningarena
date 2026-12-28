# 09. 多智能体编排与自评估

这一章解释 LightningArena 如何把原来的“一个模型生成草稿，再由规则校验”升级成可追踪的
多智能体质量工作流，以及为什么这里选择显式状态机，而不是让多个 Agent 自由聊天。

建议先阅读 [08-admin-agent-and-visualization.md](08-admin-agent-and-visualization.md)，
理解 `AgentRun`、`AgentStep`、草稿校验和审批，再读本章。

## 阅读导航

- **必须前置**：[08. 管理员 Agent 与题解可视化](08-admin-agent-and-visualization.md)。
- **建议时间**：60–90 分钟。
- **第一遍重点**：角色顺序、确定性证据、模型评审证据、质量门禁、定向修复。
- **第二遍再看**：持久化队列恢复、长期指标、配置阈值。

不要把多个角色理解成多个模型自由讨论。先把它当成一条有类型输入输出、有持久状态、有
终止条件的质量流水线，再看每个角色为什么存在。

如果第一次看到完整工作流仍觉得角色太多，先打开仓库内
[交互式系统导览](interactive/index.html) 的“Agent 质量”主题，从需求规划
逐步走到人工批准，再回到本章理解评分、恢复和长期指标。

## 最终工作流

一次管理端原创或导入任务按下面的角色执行：

```text
requirements_planner
        ↓
      author
        ↓
deterministic_validator ── Schema / contract / Docker sandbox / mutation testing
        ↓
  ┌─────┴─────────┐
  ↓               ↓
test_designer  solution_critic
  └─────┬─────────┘
        ↓
 quality_evaluator
        ↓
  hybrid_quality_gate
    ↙          ↘
repairer     persist draft
    ↓              ↓
重新进入完整校验   human review
```

实现入口仍然是
[`ProblemAuthoringAgentService._create_draft_from_model`](../../backend/services/problem_authoring_agent.py)。
角色 prompt 在
[`backend/ai/prompts/multi_agent.py`](../../backend/ai/prompts/multi_agent.py)，评分与
合并规则在
[`backend/services/agent_quality.py`](../../backend/services/agent_quality.py)。

每个角色都写入已有的 `AgentStep`，所以 SSE 时间线不需要另一套运行模型。常见步骤为：

- `planning` / `requirements_planner`
- `model_call` / `author_agent`
- `validation` / `ProblemDraftValidationAdapter`
- `test_design_review` / `test_designer`
- `solution_review` / `solution_critic`
- `evaluation` / `quality_evaluator`
- `quality_gate` / `hybrid_quality_gate`
- 后续轮次的 `model_call` / `repair_agent`
- `human_evaluation` / `admin_reviewer`

## 为什么不是 Agent 群聊

开放式群聊有三个工程问题：

1. 无法稳定判断什么时候结束。
2. 相同错误可能被多个同源模型重复认可。
3. 很难从 trace 中确认是谁修改了哪个合同。

LightningArena 使用有界工作流：角色输入输出有固定 JSON 结构，每次完整修复都重新经过硬校验。
Schema/沙箱修复受 `ARENA_AI_AUTHORING_REPAIR_ATTEMPTS` 限制，已通过硬校验后的质量修复另受
`ARENA_AI_AGENT_QUALITY_REPAIR_ATTEMPTS` 限制。这样可以估算费用、恢复失败步骤，也能对每个
角色单独统计效果。

## 两类证据

质量门禁不会只相信模型评分。

### 确定性证据

`ProblemDraftValidationAdapter` 检查：

- Pydantic/schema 和必填字段；
- ACM/Function mode 合同；
- 目标语言官方解法是否齐全；
- 用例输入输出结构；
- 官方解法是否在 Docker 沙箱通过全部生成用例；
- Python 官方解法的变异测试得分。

变异测试会生成有限个常见错误版本，例如把 `<=` 变成 `<`、把 `+ 1` 变成
`+ 0`、把布尔值反转。每个 mutant 在第一个失败用例处停止。指标为：

```text
mutation_score = killed mutants / generated mutants
```

只有存在安全变异候选时才启用该门禁。默认阈值是 0.60，可通过
`ARENA_AI_AGENT_MUTATION_SCORE_THRESHOLD` 调整。测试报告只保存 mutant id 和是否被
杀死，不保存隐藏用例值。

### 模型评审证据

独立的 Test Designer 和 Solution Critic 分别检查：

- 边界类别、样例代表性、I/O 歧义；
- 解法、解释、约束、复杂度和可视化是否一致。

生产路径会并行调用这两个互不依赖的 critic，再按固定角色顺序写入 trace；显式注入
测试 provider 时保持串行，保证单元测试桩和外部集成的调用合同可控。

Quality Evaluator 读取清洗后的候选摘要、确定性报告和两个 critic report，给出七个
维度的 0–100 分数：

| 维度 | 默认权重 |
| --- | ---: |
| statement clarity | 12% |
| sample consistency | 15% |
| test coverage | 18% |
| solution correctness | 25% |
| complexity consistency | 12% |
| visualization fidelity | 8% |
| safety | 10% |

对 `sample_consistency`、`solution_correctness` 和 `safety`，混合器取确定性分数和
模型分数中的较低值。最终通过同时要求：

1. 确定性校验通过；
2. Evaluator 决策是 `pass`；
3. 总分达到 `ARENA_AI_AGENT_QUALITY_THRESHOLD`，默认 82；
4. 不存在 `major` 或 `blocking` issue。

`major` 和 `blocking` 都是硬否决项，即使上游返回了不一致的 `pass` 决策，
`quality_gate_passes` 仍会拒绝；`minor` 和 `info` 可以保留在报告中而不单独否决。

因此模型即使返回 100 分，也不能覆盖沙箱失败或安全 veto。

## 定向修复

质量门禁不通过时，Repair Agent 会收到：

- 失败检查的名称与安全消息；
- 公开样例及公开运行摘要；
- 隐藏用例数量，不含其输入输出；
- 七维评分、issue code、证据和 repair target；
- 两个 critic 的结构化建议；
- 已清洗的上一版完整草稿。

Repair Agent 必须返回完整替换 JSON，而不是一段“已修复”的自然语言。下一轮会重新跑
所有校验和评估，不会只复查被指出的部分。

确定性校验失败时不会额外调用两个 critic，先由安全的验证摘要驱动修复；候选通过硬校验
后才进入并行 critic 和独立评估。质量层修复次数由
`ARENA_AI_AGENT_QUALITY_REPAIR_ATTEMPTS` 单独限制（默认 2、最大 4），避免把底层 schema/
沙箱重试上限放大成大量昂贵的评审调用。

管理员手工编辑或点击“重新验证”后，系统还会重新执行确定性校验、变异测试和
`deterministic_manual_quality_gate`。因此编辑后的草稿不能沿用旧分数或绕过覆盖率
门禁；需要模型再次独立评审时，可从该会话发起 Agent 重试。

## 持久化队列与恢复

Compose 使用异步出题时需设置 `ARENA_AI_AGENT_ASYNC=true`。API 先保存 `AgentRun`，再把
`run_id/user_id` 写入 `agent:tasks` Redis Stream。独立
[`backend/worker/agent_worker.py`](../../backend/worker/agent_worker.py) 消费任务。

`agent-worker` 具备：

- consumer group；
- heartbeat；
- 通过 `XPENDING` + `XCLAIM` 恢复超时任务，同时跳过仍有 heartbeat 的活跃 Worker；
- 有界重试；
- `agent:dead-letter` 死信流；
- PostgreSQL 中的 run/step checkpoint。

Redis 临时不可用时，API 会回退到本进程 BackgroundTask，避免已创建的 run 被静默
遗留。生产部署应同时运行 `api`、`worker` 和 `agent-worker`。

## 管理端质量面板

管理端 Agent 工作区会显示：

- 已评估 run 数；
- 平均质量分；
- 最终通过率；
- 首次通过率；
- 平均修复轮次；
- 人工校准次数；
- 角色调用数和累计 token 用量。

选中 run 后可以查看最新质量门禁的维度分、问题和建议。管理员可以提交“认可评估”、
“人工通过/需要修复”或“驳回”。反馈保存为 `human_evaluation` step，不覆盖自动报告。
“人工一致率”只把 `agree` 计为一致；任何 override 都用于标记自动判断与人工判断存在
分歧。

聚合 API：

```text
GET /api/v1/admin/agent/evaluations/metrics
```

人工反馈 API：

```text
POST /api/v1/admin/agent/runs/{run_id}/evaluations
```

权限仍遵循 run 所有权：普通 content admin 不能评价其他作者的 run。

## 学习者侧回答自评估

学习者侧不能承受完整出题工作流的延迟，所以仍先生成一次提示、解释、审查或对话，再由
独立 evaluator 检查：

- 是否基于公开上下文；
- 是否声称知道隐藏用例值；
- 是否泄露完整可接受解法；
- 是否符合当前页面语言；
- 是否给出可执行下一步。

通过时响应附带 `evaluation`。不通过时，后端清空可能有风险的结构化字段并展示安全替代
内容；前端 Copilot 显示质量分。Evaluator 暂时不可用时保留既有严格 response schema，
并标记 `deterministic-fallback`，避免评估服务故障让 OJ 主功能不可用。
确定性兜底还会检测隐藏用例值声明、带围栏的长代码和未带围栏但具有完整程序结构的长
代码；Evaluator 提供的 `safe_replacement` 也必须通过同一检查。

## 长期评估

版本化门禁数据集位于：

[`lightningarena/multi-agent-quality-v1.json`](../../lightningarena/multi-agent-quality-v1.json)

运行：

```bash
uv run arena benchmark
```

它覆盖确定性失败不可被覆盖、安全 blocker、重大问题硬否决、低于阈值和 Evaluator
主动要求修复等不变量。

从真实 PostgreSQL 历史生成聚合报告：

```bash
docker compose exec api uv run arena report --limit 500
```

重点观察自动分数与人工判断的一致率。如果一致率持续下降，应先校准 rubric 和阈值，
而不是简单增加 Agent 数量。

## 配置

```bash
ARENA_AI_MULTI_AGENT_ENABLED=true
ARENA_AI_AGENT_EVALUATOR_PROFILE=
ARENA_AI_AGENT_QUALITY_THRESHOLD=82
ARENA_AI_AGENT_QUALITY_REPAIR_ATTEMPTS=2
ARENA_AI_AGENT_MUTATION_TESTING_ENABLED=true
ARENA_AI_AGENT_MUTATION_SCORE_THRESHOLD=0.60
ARENA_AI_LEARNER_RESPONSE_EVALUATION_ENABLED=true
ARENA_AI_AGENT_ASYNC=true
ARENA_AI_AGENT_TASK_MAX_RETRIES=3
ARENA_AI_AGENT_PENDING_IDLE_MS=30000
ARENA_AI_AGENT_WORKER_HEARTBEAT_TTL_SECONDS=15
```

关闭 `ARENA_AI_MULTI_AGENT_ENABLED` 会回到兼容的单作者 + 确定性验证路径。关闭变异测试只影响
测试强度门禁，不影响官方解法的沙箱执行。`ARENA_AI_AGENT_ASYNC=false` 适合 host-direct
调试；Compose/生产应保持 true。`ARENA_AI_AGENT_EVALUATOR_PROFILE` 可指定一个与作者不同
的已配置 profile，减少同模型自我认可；留空时复用当前出题 profile。
Stream、consumer group、死信流和 heartbeat key 也可以通过 `.env` 调整；API 与
`agent-worker` 必须使用相同取值。

## 测试锚点

- `tests/test_agent_quality.py`：混合评分不变量、重大问题 veto、变异测试、聚合指标、版本化基准。
- `tests/test_agent_queue.py`：活跃 Worker 保护、超时恢复、重试和死信。
- `tests/test_problem_authoring_agent.py`：多角色调用顺序、手工重验证、run/step、人工反馈、队列派发。
- `tests/test_ai_service.py`：学习者回答通过、安全替换和完整代码兜底检测。
- `frontend/src/lib/schemas.test.ts`：evaluation 响应合同。
- `frontend/src/components/AICopilotPanel.test.tsx`：质量分展示。

## 本章检查点

- 哪些结论来自确定性执行证据，哪些来自模型评审？
- 为什么模型高分不能覆盖 schema、沙箱或重大问题 veto？
- 定向修复如何利用失败证据，为什么要限制次数？
- Agent Worker 崩溃后，任务如何恢复或进入死信？
- 在线质量门禁、离线 benchmark、人工反馈和学习者回答自评估分别解决什么问题？

至此专题路线完成。回到 [10. 项目讲解速查](10-project-explainer.md)，尝试先讲业务问题，
再讲角色和评分机制，避免只罗列 Agent 名称。
