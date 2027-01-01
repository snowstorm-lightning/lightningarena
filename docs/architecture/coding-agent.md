# Coding Agent 如何决定下一步

实现见[策略](../../lightningarena/agents.py)和[运行控制](../../lightningarena/execution.py)。本页用一次仓库修复说明决策、执行和验收之间的关系。术语见[领域术语表](terminology.md)，文件、容器和工具权限见[交互环境](environment.md)。

V0.2 已支持外部采样器在本地复用同一套决策逻辑。实现见[会话与推理](session-and-inference.md)，示例见[分步与批量采样指南](../guide-session.md)。Mind 真实训练采样仍待联调。

## 从现有出题流程到解题 Agent

当前的 [ProblemAuthoringAgentService](../../backend/services/problem_authoring_agent.py) 围绕草稿生成、校验、修复和审核组织工作。[AgentWorker](../../backend/worker/agent_worker.py) 消费出题任务。已有的 `AgentRun` 和 `AgentStep` 继续记录这项业务。

新的 Coding Agent 面对一项公开任务，根据观察选择下一步操作。它可以借用现有模型接入经验，独立维护每次尝试的状态。SDK 用户可以更换决策策略，也可以自行驱动环境。两种用法遵循相同的动作权限、资源限制和候选验收规则。

## 一次决策如何执行

`EpisodeRunner` 控制一次尝试的生命周期。`Agent` 根据最新观察和自身历史提出动作。`Environment` 校验动作、执行工具、返回实际结果。只有环境接受 `finish` 后，Runner 才按默认策略请求冻结候选并交给独立评测器。

```mermaid
sequenceDiagram
    participant R as EpisodeRunner
    participant A as CodingAgent
    participant M as ModelClient
    participant E as Environment
    participant V as Evaluator
    R->>E: reset()
    E-->>R: 初始观察与可用工具
    R->>A: 按公开任务重置状态
    loop 仍有预算且尚未结束
        R->>A: act(observation)
        A->>M: 在预算内发送本轮上下文
        M-->>A: 结构化决策与用量
        A-->>R: 一个 Action
        R->>E: step(action)
        E-->>R: 观察、终止或截断标记
        R->>R: 结算预算并记录步骤
    end
    alt 环境已接受 finish
        R->>E: freeze()
        E-->>R: 不可变候选
        R->>E: close() 关闭求解环境
        R->>V: 在干净环境独立验收
        V-->>R: 结构化判定
    else 未提交且策略为 require_finish
        R->>R: 记录结束原因和未评测状态
    end
    R->>R: 清理资源并结束记录
```

图中展示常规路径。模型调用、动作执行和清理都可能失败。异步核心在取消和异常路径也要执行清理。一个 Episode 内的动作串行处理，不同 Episode 各自拥有 Agent 状态、预算和可写工作空间。

### 从公开测试失败到修复

假设一个统计库的 Issue 要求修复空输入处理，并保持正常输入的行为。下面是用于说明协议的模拟步骤。

| 步骤 | Agent 请求 | 环境反馈与下一步依据 |
|---|---|---|
| 1–3 | `list_files`、`search`、`read_file` | 找到统计函数，读取实现 |
| 4 | `run_tests` | 公开测试复现问题 |
| 5–6 | `apply_patch`、`run_tests` | 原问题修复，另一项公开回归检查失败 |
| 7–9 | `read_file`、`edit_file`、`run_tests` | 重新查看相关代码，缩小修改范围，公开检查通过 |
| 10–11 | `get_diff`、`finish` | 复核变更并提交 |

如果第 6 步后 Agent 选择重新阅读文件，它可以同时更新计划。下列 JSON 是受支持的模型输出示例。

```json
{
  "plan_update": {
    "completed": ["复现空输入问题"],
    "current": "检查普通输入的回归"
  },
  "action": {
    "type": "read_file",
    "path": "src/stats.py"
  }
}
```

Agent 留存计划更新，只把 `action` 交给环境。计划只写目标和进度，文件状态取自工作空间，测试结果取自执行记录。计划允许随反馈调整，也可以关闭。简单算法任务无需额外调用规划模型。

## 每次模型调用能看到什么

现有 [BaseAIProvider](../../backend/ai/providers/base.py) 接受两段文本，[OpenAICompatibleProvider](../../backend/ai/providers/openai_compatible.py) 请求 JSON 并提取用量。新 SDK 将模型适配器放在 `lightningarena/model_clients/`。

异步 `Agent.act` 通过 `await model.generate(request)` 请求下一步决策。`ModelClient.generate` 接收多轮消息、授权工具描述、采样配置和输出上限，返回内容、实际模型信息、结束原因及可用的用量信息。首版优先支持 JSON 动作和模拟响应，后续原生工具调用也转换为同一种 Action。

每次调用前，Agent 按以下顺序组织上下文。

1. 保留系统约束、公开任务目标、可用工具、剩余预算和最新反馈。文件内容与工具输出是任务数据，不能更改权限。
2. 预留模型输出空间，加入可选计划和已核实的工作区摘要。
3. 按策略选择历史。`FullHistoryContext` 用于短任务基线。超出容量时明确报告限制。`SlidingWindowContext` 在剩余容量中优先保留最近的完整动作与反馈对，标记被省略的范围。
4. 对过长的观察给出截断标记和可继续读取的范围。对多模态引用先检查读取、外发权限和模型能力，记录任何显式转换。若必要输入仍无法容纳，返回明确错误。

上下文裁剪只影响本轮模型输入。轨迹保留经许可的交互事件、模型调用与步骤的关联，以及裁剪和转换记录。隐藏用例、认证信息、未经授权的文件及模型私有推理不进入公开记录。详见[数据与评测](data-and-evaluation.md)。

## 预算与恢复

一次决策最多产生一个环境动作。一次模型请求算一次调用，一次 `env.step` 及其反馈组成一个步骤。Runner 在每次请求前检查并预留预算，模型客户端在实际发出每次请求时计数，环境在执行工具前检查权限和资源。模型重试不能绕过预算。

例如，模型先返回无效 JSON，修正后才发出 `run_tests`，应记录 **2 次模型调用、1 个环境步骤、1 次测试执行**。另计 Token、总时长、工具输出和单次执行上限。用量缺失时标为未知，估算值单独标记。独立验收使用单独预算。

| 发生的事 | 谁处理 | 恢复规则 |
|---|---|---|
| 响应格式无效或包含多个动作 | Agent | 不执行部分动作，返回格式反馈并有限次重试 |
| 模型服务超时 | 模型客户端 | 在剩余预算内有限退避，耗尽后记录模型服务错误 |
| 工具或路径未经授权 | 环境 | 拒绝执行，给出安全的结构化反馈 |
| 公开测试失败 | Agent | 用作修复依据，保留失败步骤 |
| 写入或 Patch 的执行结果未知 | Runner 与环境 | 先核对文件版本和差异，无法确认时中止，避免重复修改 |
| 相同状态下反复提交同一动作且反馈无变化 | Runner | 达到配置阈值后提示，持续停滞时记录终止原因 |
| Docker 不可用或环境丢失 | Runner | 停止执行，按基础设施故障记录并清理，禁止宿主机回退 |

默认 `require_finish` 要求显式提交。预算耗尽导致截断时，记录未提交的事实。若实验要评测最后有效状态，应事先指定并记录该策略。独立判定与 Agent 的完成声明分开报告。

## 怎样验证策略有效

| 对象 | 研究或验证目标 |
|---|---|
| `ScriptedAgent` | 直接提供固定动作，检查环境、冻结和重放 |
| `CodingAgent` + `MockModelClient` | 返回预设模型响应，覆盖解析错误、重试、规划和上下文裁剪 |
| `SingleShotAgent` | 一次模型生成候选，由固定逻辑逐步写入和提交，不允许模型根据测试反馈修复 |
| [RawCodeAgent](../../lightningarena/agents.py#L227) | 单轮 Python 算法基线，模型直接生成源码。与 SFT 共用公开提示，写入与提交由 Arena 完成 |
| `CodingAgent` + 真实模型 | 评估多轮工具调用与修复的收益和成本 |

先在固定任务、模型、预算上只替换上下文策略，再单独切换规划。报告独立验收成功率、调用次数、Token、耗时及失败归因。对比单次生成与多轮修复时同时列出预算差异。确定性模拟结果和真实模型实验分开报告。完整场景见[实施与验收路线](../roadmap/v0.1.md)。
