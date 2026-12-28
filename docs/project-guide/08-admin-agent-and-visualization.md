# 08. 管理员 Agent 与题解可视化

这篇专门讲 LightningArena 的管理员出题/导入 Agent，以及它和题解可视化之间的关系。它比
[04-ai-and-safety.md](04-ai-and-safety.md) 更偏实现设计：为什么要这样分层、一次
Agent run 会经过哪些状态、哪些数据能进入模型、哪些数据只能留在管理员侧、可视化 JSON
如何从 Agent 草稿一路到普通用户页面。

读这篇时建议同时打开三个文件：

- 后端主服务：[backend/services/problem_authoring_agent.py:430](../../backend/services/problem_authoring_agent.py#L430)
- 管理端 API：[backend/api/admin_agent.py:88](../../backend/api/admin_agent.py#L88)
- 可视化模板与 Agent spec 适配：[frontend/src/lib/algorithmVisualizations.ts:483](../../frontend/src/lib/algorithmVisualizations.ts#L483)

当前出题链路已经升级为多角色编排。本篇继续负责草稿、审批、trace 和可视化基础；
规划、测试设计、解法审查、混合质量门禁、变异测试和 Agent Worker 的最新设计见
[09-multi-agent-and-evaluation.md](09-multi-agent-and-evaluation.md)。

## 阅读导航

- **必须前置**：[04. AI 接入与安全边界](04-ai-and-safety.md)。
- **建议了解**：[03. 数据模型与题目模式](03-data-and-problem-modes.md)。
- **建议时间**：主流程 60 分钟，代码锚点与测试另留 30 分钟。
- **第一遍重点**：run/session/step、草稿生命周期、校验、审批、trace 清洗。
- **第二遍再看**：修复循环、SSE、导入预解析和 visualization spec。

第一次阅读只追一条“原创出题 → validated draft → 人工批准”主线；导入、追问、重试和
可视化回退都可以第二遍再接入。

可以先打开仓库内 [交互式系统导览](interactive/index.html) 的“Agent 质量”主题。它把多角色工作流压成可点击
步骤，并明确区分确定性证据、模型评审、混合门禁、定向修复和人工批准；建立主线后再阅读
本章的 run/session/step 实现细节。

## 设计目标

管理员 Agent 不是一个“模型返回什么就直接发布”的功能。它的设计目标有四个：

1. **内容生产效率**：管理员可以原创出题，也可以导入已有材料并改写成 LightningArena 草稿。
2. **发布前质量门槛**：草稿必须经过 schema、用例、官方解法和沙箱校验；失败可以有限次自修复。
3. **可追踪可返工**：每次运行保存 `AgentRun` 和 `AgentStep`，前端能通过会话、时间线、SSE、追问和重试看清楚发生了什么。
4. **学习体验一致**：Agent 尽量生成和官方题解匹配的 `visualization`，发布后普通用户在题解底部进入可视化页；如果题目没有 Agent spec，前端再回退到题目定制或通用模板。

这四个目标对应四条边界：

- 模型输出只能落到草稿，不能绕过管理员审批。
- 隐藏用例和导入原文不能进入普通用户接口或学习者侧 AI。
- Agent trace 面向管理员排障，但仍要清洗 prompt、代码、隐藏用例、原文和密钥。
- 可视化必须解释官方解法，不应该只是“入口展示”或和题目无关的动画。

## 代码结构地图

| 层 | 主要文件 | 负责什么 |
| --- | --- | --- |
| API | [backend/api/admin_agent.py:88](../../backend/api/admin_agent.py#L88) | 管理员出题、导入、run/session 查询、SSE、追问、重试、草稿审批。 |
| Service | [backend/services/problem_authoring_agent.py:430](../../backend/services/problem_authoring_agent.py#L430) | 调模型、解析 JSON、校验、修复、持久化、发布、生成官方解法。 |
| Prompt | [backend/ai/prompts/problem_authoring.py:4](../../backend/ai/prompts/problem_authoring.py#L4) | 原创、导入和单语言官方解法的系统提示与 JSON schema。 |
| Schema | [backend/schemas/problem_authoring.py:21](../../backend/schemas/problem_authoring.py#L21) | 管理端请求、模型输出、草稿响应、run/session 响应。 |
| Model | [backend/models/__init__.py:248](../../backend/models/__init__.py#L248) | `ProblemDraft`、`AgentRun`、`AgentStep` 持久化。 |
| Public problem | [backend/services/problem_service.py:232](../../backend/services/problem_service.py#L232) | 普通题目详情读取公开样例和 `Problem.visualization_json`。 |
| Frontend API | [frontend/src/lib/api.ts:633](../../frontend/src/lib/api.ts#L633) | 管理端 Agent API client、SSE client、普通题目详情。 |
| Admin UI | [frontend/src/main.tsx:3841](../../frontend/src/main.tsx#L3841) | 管理后台 Agent 工作区、会话列表、时间线、草稿预览。 |
| Visualizer | [frontend/src/components/AlgorithmVisualizer.tsx:381](../../frontend/src/components/AlgorithmVisualizer.tsx#L381) | 交互式步骤、状态面板、播放/下一步/重置。 |
| Visual templates | [frontend/src/lib/algorithmVisualizations.ts:6939](../../frontend/src/lib/algorithmVisualizations.ts#L6939) | Agent spec 优先，题目定制模板其次，算法族通用模板兜底。 |

## 数据模型

Agent 相关数据分三类保存：

- `ProblemDraft`：尚未发布的题目草稿。核心字段在 [backend/models/__init__.py:248](../../backend/models/__init__.py#L248)。其中 `visualization_json` 保存题解匹配可视化；`source_metadata_json` 保存草稿来源、导入原文长度、导入说明、Agent session id 等管理员元数据。
- `AgentRun`：一次 Agent 执行。字段在 [backend/models/__init__.py:289](../../backend/models/__init__.py#L289)，包括 `run_type`、`status`、`input_json`、`output_json`、`model_profile`、`locale`、`draft_id`。
- `AgentStep`：一次 run 内的步骤。字段在 [backend/models/__init__.py:313](../../backend/models/__init__.py#L313)，用于 trace timeline，例如 `plan`、`model_call`、`extract_rewrite`、`validation`、`persistence`、`agent_chat`。

发布后的正式题目用 `Problem.visualization_json` 保存可视化，字段在
[backend/models/__init__.py:100](../../backend/models/__init__.py#L100)。批准草稿时从
`ProblemDraft.visualization_json` 复制到 `Problem.visualization_json`，入口是
[approve_draft](../../backend/services/problem_authoring_agent.py#L1097)。

## 权限模型

管理后台不是只靠前端隐藏按钮。Agent API 用服务端权限约束：

- 创建原创或导入草稿需要 `problem:create_own`，入口分别是 [create_problem_draft](../../backend/api/admin_agent.py#L88) 和 [create_problem_import](../../backend/api/admin_agent.py#L129)。
- 读取草稿、run、session 至少需要 create/update/publish 之一，或者管理员角色；检查在 [require_problem_draft_read_permission](../../backend/api/admin_agent.py#L57)。
- 追问和重试需要创建权限，且非管理员只能操作自己的 run；所有权检查在 [_ensure_own_run_or_admin](../../backend/api/admin_agent.py#L652) 和 service 层的 `_ensure_run_access`。
- 审批发布需要 `problem:publish_own`，入口是 [approve_problem_draft](../../backend/api/admin_agent.py#L529)。

普通用户只能通过题目详情看到发布后的题面、公开样例、官方题解和可视化；看不到草稿、run、
step、导入原文、隐藏用例内容或 trace。

## 一次原创出题 run 的生命周期

原创出题从 [ProblemAuthoringAgentService.create_draft](../../backend/services/problem_authoring_agent.py#L441)
进入，它调用统一的 [_create_draft_from_model](../../backend/services/problem_authoring_agent.py#L899)。

流程如下：

1. API 接到 `POST /api/v1/admin/agent/problem-drafts`。
2. 如果是正常 FastAPI background task 路径，先通过 [enqueue_draft_run](../../backend/services/problem_authoring_agent.py#L530) 创建 `running` 状态的 `AgentRun`，立即把 `run_id/session_id` 返回给前端。
3. 后台任务 [_execute_agent_run_background](../../backend/api/admin_agent.py#L619) 重新打开数据库 session，按 run input 执行真正的 service 流程。
4. service 先记录 `plan` step，列出计划和最大修复次数。
5. 调 provider 的 JSON completion，记录 `model_call` step；模型只返回 JSON，不允许 Markdown 包裹。
6. 用 [AuthoredProblemDraft](../../backend/schemas/problem_authoring.py#L219) 解析模型输出。
7. 用 [ProblemDraftValidationAdapter.validate](../../backend/services/problem_authoring_agent.py#L148) 做校验，包括字段、用例、官方解法和沙箱结果。
8. 校验失败且未超过次数时，构造修复上下文，再次请求模型返回完整替换 JSON。
9. 最终把草稿、用例、官方解法、多语言目标、可视化、source metadata、validation report 写入 `ProblemDraft`。
10. run 标记为 `succeeded`，记录 `persistence` step；如果失败，[_fail_run](../../backend/services/problem_authoring_agent.py#L2561) 写入失败状态和错误摘要。

前端不需要同步等待模型完成。它使用 [streamAdminAgentRun](../../frontend/src/lib/api.ts#L842)
订阅 SSE；后端事件流在 [stream_agent_run_events](../../backend/api/admin_agent.py#L237)。
事件包括 `snapshot`、`step`、`draft_ready`、`run_status` 和 `heartbeat`。

## 一次导入 run 的生命周期

导入题目从 [ProblemAuthoringAgentService.create_import_draft](../../backend/services/problem_authoring_agent.py#L468)
进入。它和原创出题共用后半段“校验、修复、持久化、审批”流程，但前半段不同：

- 输入 schema 是 [ProblemImportRequest](../../backend/schemas/problem_authoring.py#L78)，`raw_material` 限制 20 到 30000 字。
- source metadata 初始包含 `kind: "imported"`、`source_url`、`raw_material`、`raw_material_length`、`import_notes` 和 `rewrite_policy`。
- 如果是 ACM 原文且能抽出中文样例和 Python 代码，会先走 [_structured_import_candidate](../../backend/services/problem_authoring_agent.py#L749) 做结构化预检。
- 结构化预检不是直接发布；它只把可验证的样例、代码和语言情况变成摘要，再通过 import prompt 让模型重写题面和题解。
- 真正调模型时使用 [IMPORT_SYSTEM_PROMPT](../../backend/ai/prompts/problem_authoring.py#L22) 和 [build_import_prompt](../../backend/ai/prompts/problem_authoring.py#L165)，强调“抽取意图、调和矛盾、重写表达、替换不合约束的代码”。

导入原文只在草稿元数据中保留给管理员追溯。管理员响应会通过
[_draft_source_metadata](../../backend/api/admin_agent.py#L1142) 移除 `raw_material`，只展示安全摘要；
session message 也只显示“导入原始材料（N 字）”，见 [_session_messages](../../backend/api/admin_agent.py#L860)。

## Prompt 和 schema 合同

Agent prompt 的核心不是自然语言说明，而是“硬性 JSON 合同”：

- [JSON_SCHEMA](../../backend/ai/prompts/problem_authoring.py#L60) 定义模型应返回的草稿形状。
- [AuthoredProblemDraft](../../backend/schemas/problem_authoring.py#L219) 是服务端真正校验的 Pydantic 模型。
- [AuthoredVisualization](../../backend/schemas/problem_authoring.py#L204) 要求 `kind/title/subtitle/invariant/input/complexity/steps`。
- [AuthoredVisualizationStep](../../backend/schemas/problem_authoring.py#L186) 要求每步必须有 `state`，并且 `operation`、`decision`、`delta` 至少有两个非空。

这层合同解决两个问题：

- 后端不能相信模型“看起来像 JSON”的输出，必须用 schema 解析失败就进入修复或失败路径。
- 可视化不能只是一段说明文字；每一步都要有可渲染状态，例如数组、指针、窗口、DP 表、图、拓扑队列、并查集、bit rows、栈、队列或变量。

prompt 还明确要求：可视化要描述同一个官方解法，只能使用公开样例或很小的自造 toy input，不能使用隐藏用例内容。硬要求在
[build_prompt](../../backend/ai/prompts/problem_authoring.py#L129) 和
[build_import_prompt](../../backend/ai/prompts/problem_authoring.py#L165)。

## 校验与修复

校验器入口是 [ProblemDraftValidationAdapter.validate](../../backend/services/problem_authoring_agent.py#L148)。
它的职责不是只看字段是否存在，还要让草稿接近可发布状态：

- 检查题目模式、函数签名、输入输出格式、用例数量和解法语言。
- 规范 Function mode 输入，兼容 JSON-line、参数数组和参数名对象等常见模型输出形状。
- 执行官方解法，确认公开样例和隐藏用例的期望输出与解法一致。
- 对 `both` 模式校验 canonical function 解法，避免 ACM scaffolding 混入函数式官方解法。

如果失败，[_validation_repair_context](../../backend/services/problem_authoring_agent.py#L2308)
会构造下一轮 prompt 上下文。这里有一个重要安全设计：它会从所有隐藏用例输入和输出中收集敏感值，
然后把上一版题面、解法、解释、validation notes 里的相同内容替换成 `[hidden]`。给模型的 repair
context 只包含：

- failed check 名称和消息。
- case summary。
- 公开用例结果摘要。
- 公开样例内容。
- 隐藏用例数量。
- 已清洗的上一版草稿。

所以模型可以知道“哪里失败了”，但不能把上一轮隐藏用例原样带回 prompt 或 trace。

最大修复次数通过 [authoring_repair_attempts](../../backend/services/problem_authoring_agent.py#L91)
读取配置，统一流程里用 `authoring_repair_attempts() + 1` 作为总尝试次数。

## Trace 清洗

Agent trace 是排障工具，但不能成为泄露通道。API 返回 run/step 前会走清洗逻辑：

- 精确 redaction key 在 [TRACE_REDACT_EXACT_KEYS](../../backend/api/admin_agent.py#L48)，包括 `case_results`、`code`、`current_code`、`hidden_testcases`、`official_solution_code`、`official_solutions`、`prompt`、`raw_material`、`testcases`。
- token 指标如 `prompt_tokens`、`completion_tokens` 被允许保留，因为它们是用量指标，不是密钥。
- [_safe_trace_payload](../../backend/api/admin_agent.py#L957) 会把 `raw_material` 替换成 `raw_material_length`，把 `validation` 压缩成摘要。
- [_safe_trace_value](../../backend/api/admin_agent.py#L973) 对嵌套对象做深度和数量限制。
- [_safe_trace_text](../../backend/api/admin_agent.py#L1021) 对长文本截断。

service 层还有 [_safe_run_context](../../backend/services/problem_authoring_agent.py#L2401)，用于
“对一次 Agent run 追问”时构造模型上下文。也就是说，trace 清洗不只是前端展示层行为；后端再次调用
AI 时也使用安全上下文。

## 会话、追问和重试

最早的 Agent run 是一次性记录，后来升级成 session 视角，方便管理员围绕同一个题目持续返工。

会话 id 的来源：

- 新 run 默认用自己的 `run_id` 作为 `agent_session_id`。
- 重试沿用父 run 的 session id。
- 旧数据没有 session id 时，[_run_session_id](../../backend/api/admin_agent.py#L755) 会按 raw material 或 topic 生成 legacy session id。
- 草稿侧也会从 `source_metadata_json.agent_session_id` 找 session，入口是 [_draft_session_id](../../backend/api/admin_agent.py#L786)。

前端左侧抽屉显示 session 列表，入口在 [AdminPage](../../frontend/src/main.tsx#L3841) 里的
`agentSessionsQuery`；中间时间线由 [AgentSessionTimeline](../../frontend/src/main.tsx#L3449)
渲染；右侧抽屉是草稿预览和编辑。

追问入口：

- API：[create_agent_run_message](../../backend/api/admin_agent.py#L326)
- Service：[chat_about_run](../../backend/services/problem_authoring_agent.py#L1175)
- Frontend：[api.adminAgentFollowUp](../../frontend/src/lib/api.ts#L695)

追问的定位是“解释 run、诊断失败、给重试建议”，不是重新发布内容。模型看到的是
`_safe_run_context`，不是原始 prompt、原文、隐藏用例或完整代码。

重试入口：

- API：[retry_agent_run](../../backend/api/admin_agent.py#L359)
- Service：[retry_run](../../backend/services/problem_authoring_agent.py#L1261)
- Frontend：[api.adminRetryAgentRun](../../frontend/src/lib/api.ts#L701)

重试会把管理员的 guidance 附加到 `constraints` 或 `import_notes`，沿用同一个 session，生成新的 run 和新的 draft。这样旧草稿不会被静默覆盖，管理员可以比较多次结果后再审批。

## 审批发布路径

草稿只有 `validated` 状态才能审批发布。发布入口：

- API：[approve_problem_draft](../../backend/api/admin_agent.py#L529)
- Service：[approve_draft](../../backend/services/problem_authoring_agent.py#L1097)

发布时会创建：

- `Problem`：复制标题、slug、描述、难度、标签、模式、格式、函数签名、时间/内存、提示和 `visualization_json`。
- `TestCase`：从草稿 `testcases_json` 转成正式用例，保留 `io_metadata_json`。
- `Solution`：从 `official_solutions_json` 转成正式官方解法。

注意 `ProblemDraft.source_metadata_json` 不会复制到 `Problem`。导入原文和草稿来源信息留在管理员草稿体系内。

普通题目详情从 [ProblemService.get_problem_by_id](../../backend/services/problem_service.py#L232)
读取正式题目。它只查询非隐藏用例，并通过 [_visualization](../../backend/services/problem_service.py#L295)
解析 `Problem.visualization_json`。响应 schema 在 [ProblemDetail](../../backend/schemas/problem.py#L36)。

## 题解可视化链路

LightningArena 的可视化有三层来源，优先级从高到低：

1. **题目级 Agent spec**：`Problem.visualization_json`。新增原创/导入题如果 Agent 生成了可视化，前端优先展示它。
2. **seed 题定制 demo**：`DEMO_FACTORIES` 中为特定 slug 写的题目专属演示，入口在 [frontend/src/lib/algorithmVisualizations.ts:985](../../frontend/src/lib/algorithmVisualizations.ts#L985)。
3. **算法族通用模板**：根据 tag/slug 选择扫描、哈希、双指针、窗口、DP、图、栈、堆等模板，入口是 [templateVisualization](../../frontend/src/lib/algorithmVisualizations.ts#L6907)。

总入口是 [getAlgorithmVisualization](../../frontend/src/lib/algorithmVisualizations.ts#L6939)：

```text
externalVisualization(problem)
  ?? problem-specific curated demo
  ?? curatedVisualization(problem)
  ?? templateVisualization(problem)
```

这就是为什么 Agent 生成的 spec 必须“题解匹配”：一旦存在，它会覆盖通用模板。如果 spec
只写成笼统步骤，用户看到的就会比内置模板更差。

Agent spec 转前端 demo 的适配器是 [externalVisualization](../../frontend/src/lib/algorithmVisualizations.ts#L483)。
它把 `state` 里的结构转换成前端可渲染字段：

- `array` / `chars`：线性数据和字符序列。
- `pointers` / `window`：双指针、滑动窗口、二分边界。
- `hashRows` / `variables`：哈希表、计数器、当前答案等轻量状态。
- `grid` / `dp` / `dependencies`：矩阵、动态规划表、依赖单元。
- `graph` / `topo` / `dsu`：图搜索、拓扑排序、并查集。
- `bitRows`：异或、掩码、位压缩状态。
- `stack` / `queue`：栈、单调栈、BFS 队列、拓扑队列。
- `result`：当前输出或阶段性结论。

渲染组件是 [AlgorithmVisualizer](../../frontend/src/components/AlgorithmVisualizer.tsx#L381)。
它提供“上一步、播放、下一步、重置、range slider”，并通过
[StepInsights](../../frontend/src/components/AlgorithmVisualizer.tsx#L341) 展示每步的动作、判断和变化。

题解底部的入口在 [OfficialSolution](../../frontend/src/main.tsx#L2467)，独立可视化页在
[VisualizerPage](../../frontend/src/main.tsx#L2507)。知识图谱也会把有可视化的推荐题标出来，入口在
[TrainingGraph](../../frontend/src/components/TrainingGraph.tsx#L48)。

## 如何写好的 Agent 可视化 spec

好的可视化不是把题解拆成几段文字，而是让用户能回答三个问题：

- **现在处理谁？** 用 active cell、pointer、queue current、graph frontier 或 bit row 标出来。
- **为什么这么做？** `decision` 要解释分支条件、剪枝理由、单调性、入度、窗口合法性、DP 依赖等。
- **状态发生了什么变化？** `delta` 要说清楚哈希表新增、窗口收缩、dp 更新、parent 合并、indegree 递减、best 改变等。

不同算法族建议用不同状态面板：

| 算法/题型 | 推荐状态 | 说明重点 |
| --- | --- | --- |
| 异或/位运算 | `bitRows` + `variables` | 显示二进制位、累积值、哪些位变化。 |
| 二分答案/边界 | `array` + `pointers` + `variables` | 显示搜索区间定义、mid 含义、保留哪一侧。 |
| 双指针/分区 | `array` + `pointers` | 指针移动条件、交换或跳过的原因。 |
| 滑动窗口 | `chars/array` + `window` + `hashRows` | 窗口合法性、扩张/收缩、计数变化。 |
| DP | `dp` + `activeCell` + `dependencies` | 状态定义、转移来源、当前值为什么最优。 |
| 图搜索 | `graph` + `queue/stack` | frontier、访问状态、下一层或回退。 |
| 拓扑排序 | `topo` | 入度变化、入队条件、输出顺序。 |
| 并查集 | `graph` + `dsu` | union 条件、parent/rank 变化、连通性判断。 |
| 堆/Top K | `array` + `heap` 可用 `variables/hashRows` 表示 | 堆内元素、弹出/压入理由、当前第 K 个值。 |
| 设计类数据结构 | `variables` + `stack/queue/hashRows` | 每个操作前后内部结构如何变化。 |

如果同一个算法族的题目思想不同，应该选择更贴近题解的状态。例如“二分答案”展示的是答案区间和 predicate；“二分查找重复数”展示的是值域 `[lo, hi]`、`mid`、`count(<=mid)` 和抽屉原理；“有序数组二分”展示的是下标区间、目标比较和半边丢弃。它们都叫 binary，但不应该用同一个空泛模板。

## 新增 Agent 能力时的改动顺序

如果以后继续增强 Agent，不建议先改 UI。更稳的顺序是：

1. 先改 schema：请求/响应或 `AuthoredProblemDraft` 是否需要新字段。
2. 再改 prompt：告诉模型字段含义和硬性规则。
3. 再改 service：解析、校验、修复上下文、持久化、审批复制。
4. 再改 API：读写权限、响应转换、trace 清洗。
5. 再改前端：表单、timeline、预览、可视化或错误反馈。
6. 最后补测试：service 单测、API client 测试、visualizer 渲染测试、必要时浏览器验收。

尤其要注意：任何进入 Agent trace、追问上下文或普通用户详情的新字段，都要明确它是否可能包含隐藏用例、导入原文、代码、token、密钥或长 prompt。

## 测试定位

后端 Agent 测试主要在 [tests/test_problem_authoring_agent.py](../../tests/test_problem_authoring_agent.py)：

- 草稿生成、导入、校验、修复、审批。
- source metadata 和导入原文边界。
- session、follow-up、retry。
- 隐藏用例不进入 repair prompt 或官方解法生成上下文。
- `visualization_json` 从草稿复制到正式题目。

普通题目详情暴露可视化的测试在 [tests/test_problem_detail_api.py:262](../../tests/test_problem_detail_api.py#L262)。

前端可视化测试在 [frontend/src/components/AlgorithmVisualizer.test.tsx:626](../../frontend/src/components/AlgorithmVisualizer.test.tsx#L626)，覆盖 seed 题可视化、题目专属 demo、Agent 生成 spec、graph/dsu/bitRows/topo 等状态面板。前端 API client 的 follow-up/retry 测试在
[frontend/src/lib/api.test.ts:261](../../frontend/src/lib/api.test.ts#L261)。

文档或实现改动影响这些链路时，至少跑：

```bash
uv run pytest tests/test_problem_authoring_agent.py tests/test_problem_detail_api.py
cd frontend && npm test -- AlgorithmVisualizer.test.tsx
cd frontend && npm test -- api.test.ts
```

交付较大变更前仍按仓库约定跑完整矩阵：

```bash
uv run ruff check .
uv run pytest
(cd frontend && npm run build)
(cd frontend && npm test)
```

## 讲解口径

可以这样总结 Agent：

LightningArena 的管理员 Agent 是一个有审计、有校验、有安全边界的内容生产流水线。模型只负责提出结构化草稿，服务端负责验证合同、运行官方解法、清洗修复上下文、记录步骤、保护隐藏用例和导入原文。管理员通过 session timeline 追踪每次生成、追问失败原因、带 guidance 重试，并且只有 validated draft 能审批成正式题目。题解可视化也是这条流水线的一部分：Agent 可以生成题解匹配的 renderable state spec，发布后前端优先展示它；没有 spec 时再使用题目专属或算法族模板兜底。

## 本章检查点

- `AgentRun`、`AgentStep`、`ProblemDraft` 分别保存什么？
- schema 合法、官方解法可运行、草稿可发布是同一个状态吗？
- 为什么 repair context 仍需清洗隐藏用例和原始材料？
- 哪一步必须由管理员触发？
- Agent visualization 不可用时，前端有哪些回退层？

能回答这些问题后，再进入
[09. 多智能体编排与自评估](09-multi-agent-and-evaluation.md)；否则多角色名称会掩盖真正的
草稿和审批状态。
