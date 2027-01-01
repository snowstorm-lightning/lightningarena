# 两种调度方式如何共用一个 Coding Agent

[三项目协作](lightning-integration.md) · [编程数据与溯源](programming-data.md) · [V0.1 交互流程](coding-agent.md)

**V0.2 已提供本地异步 Session 和批量采样入口。** 外部驱动器可接管推理，继续使用 Arena 的 Agent、环境和验收规则。可运行示例见[会话指南](../guide-session.md)。远程会话服务、Mind 在线训练及 Lab 编排仍待联调。

## 从当前实现出发

V0.1 的 [run 和 run_async](../../lightningarena/sdk.py) 共用 [EpisodeRunner](../../lightningarena/execution.py)。[CodingAgent.act](../../lightningarena/agents.py) 在一次调用中组织上下文、等待模型、解析回复并按需纠正格式。外部策略可直接使用 [Environment](../../lightningarena/environments.py) 的 `reset`、`step` 和 `freeze`。直接调用环境时，调用方还要安排轨迹记录、停滞检测、资源清理和独立验收。

V0.2 的 [Session](../../lightningarena/session.py) 复制 Agent 配置，将模型调用交给外部驱动器。**Session 管理正在进行的交互，Episode 标识一次尝试并关联其持久记录。** 每次尝试拥有独立的 Agent 状态、预算和可写工作空间。

| 希望控制的部分 | 入口 | 状态 |
| --- | --- | --- |
| 直接获得一次运行结果 | `run` 或 `run_async` | V0.1 可用 |
| 保留 Arena 的 Agent，自己调度推理 | `Session.start`、`Session.advance` 和 `run_batch` | V0.2 可用 |
| 自行决定每个动作 | `Environment.reset` 和 `Environment.step` | V0.1 可用 |

## 谁决定下一步

| 参与方 | 责任 |
| --- | --- |
| Arena Agent | 组织任务与历史，维护显式计划和记忆，构建请求，解析回复，提出动作或纠正请求 |
| Arena Session 与 EpisodeRunner | Session 跟踪待处理请求。Runner 管理预算与轨迹，处理停滞与终止，协调冻结、清理和独立评测 |
| Arena Environment | 检查工具、参数、路径与资源权限，在隔离环境中执行并返回实际观察 |
| Arena Runner 或 Mind Rollout Engine | 每次会话选定一个驱动方，决定何时发起推理、如何调度并发与交回回复 |
| Mind 推理与训练端 | 按模型编码和采样，保存训练所需的采样证据，按实验策略计算奖励与损失 |
| Lab | 指定对照变量、预算和分析策略，比较不同模型、Agent 或上下文策略的结果 |

Arena 可以独立接入模拟客户端或第三方端点。按[项目分工](lightning-integration.md)，Mind 负责训练，Lab 可离线分析报告。外部适配器可用版本化请求和回复对接其他进程，Session 本体保留在运行它的进程内。

## 在模型调用处暂停和继续

以下是一次仓库修复的示意。驱动方可以在等待期间调度其他会话，同一会话的环境操作仍串行执行。

```mermaid
sequenceDiagram
    participant D as 外部采样器
    participant S as Session 与内置运行循环
    participant E as Environment
    participant V as Evaluator
    D->>S: start()
    S->>E: reset()
    E-->>S: 初始观察
    loop 有预算且需要模型决策
        S-->>D: 请求标识与模型输入
        D->>D: 单独推理或批量采样
        D->>S: advance(请求标识, 回复)
        alt 格式需要纠正
            S->>S: 记录失败并准备纠正请求
        else 产生合法动作
            S->>E: step(action)
            E-->>S: 观察与终止状态
        end
    end
    alt 环境已接受提交
        S->>E: 冻结候选并关闭工作空间
        S->>V: 从干净基线独立验收
        V-->>S: 允许披露的聚合判定
    else 提交前截断或中止
        S->>E: 关闭工作空间
    end
    S-->>D: 结束原因与可用结果
```

设计时的 `prepare` 和 `consume` 分别描述组织请求和处理回复，SDK 没有提供这两个方法。实现保留了 `act()` 协程，在计量客户端完成授权与预算预留后，由 Session 的 `_generate` 暴露待处理请求并等待回复。`advance` 恢复同一协程，直到下次请求或终态。使用 `async with` 确保异常与取消时执行清理。

例如 [RawCodeAgent](../../lightningarena/agents.py#L227) 请求一次纯 Python 源码，随后写入文件并自动提交。两个环境步骤只需一次推理。多轮 `CodingAgent` 则可在格式纠正后再次请求推理。`run_batch` 按请求 ID 分发已就绪会话的回复，允许返回顺序与采样顺序不同。

## 推理协议与适配器

采用模型无关的内部协议。OpenAI 兼容接口是适配器之一。[现有客户端](../../lightningarena/model_clients/__init__.py) 已支持文本请求、模拟响应与用量记录。原生工具调用和真实多模态推理仍需相应适配器与验证。

- **[请求 1.0](../../contracts/session-request.v1.schema.json)** 携带有序消息、获准发送的内容片段、采样参数、输出上限和已省略的历史轮数。多轮策略将工具定义写进提示。发送到云端前另查外发授权及端点能力。
- **[回复 1.0](../../contracts/session-response.v1.schema.json)** 包含公开生成文本，可附模型标识、结束原因、实测总 Token 和策略版本。Agent 按策略解释纯代码或 JSON 动作，环境再次校验权限。`advance_dict` 接受已解码的回复对象。
- **上下文**由 Arena 决定保留哪些历史与反馈。推理端负责模板、分词和长度核算。无法容纳时须明确反馈，禁止静默截断。当前不会自动按远程分词结果重建上下文。

## 计量、重试与归因

按 `episode_id` 关联会话内的模型调用 `call_id` 和环境步骤 `step_id`。用 `request_id` 匹配回复，重复或错误的 ID 会被拒绝。`current()` 可查询当前请求或终态。用 `fail(request_id, retryable=True)` 报告临时故障，重试会产生新的 `call_id`。

例如两次模型调用分别产生无效格式和有效的 `apply_patch`，只执行一次文件修改。实际采样时的 `policy_version` 可随回复传入。采样组、训练运行与实验标识由未来接入的 Mind 和 Lab 另行维护。

| 情况 | 处理方式 |
| --- | --- |
| 格式错误或模型服务短暂故障 | Agent 纠正格式，调用方处理服务重试。每次实际推理请求均计入调用和 Token 预算，实测与估算分列 |
| 回复重复、迟到或写入结果不明 | 核对待处理请求和工作区版本，已执行的修改不得重复应用。无法确认时中止并保留故障记录 |
| 时间或资源耗尽 | 等待采样回复仍占用交互总时限，超时后迟到的回复无法恢复会话。环境限制步骤、测试与沙箱资源，外部驱动器负责推理超时与批次调度 |
| 提交后评测服务超时 | 保留冻结候选并记录基础设施故障。可独立重评，同一候选的重评不增加模型尝试次数 |

## 哪些内容允许留存和训练

| 范围 | 处理规则 |
| --- | --- |
| 可披露的行为 | 按授权记录动作、公开反馈、候选和聚合结果。显式计划只保留目标与进度 |
| 模型主动提供的公开说明 | 与动作分开，按用途决定能否留存、展示和训练。允许展示不自动授予训练权限 |
| 受限训练资料 | Mind 按授权保存实际采样的 Token ID、逐 Token 概率信息和训练掩码。通过调用标识关联，排除在公开轨迹之外 |
| 排除项 | 不采集或重构模型未公开的内部推理。密钥和私有验收材料不得进入解题输入、轨迹或训练导出 |

V0.2 的 `model_result` 仍只记录调用元数据，无法据此恢复原始回复或采样概率。事后从最终代码构造的样本要标明派生来源。训练目标选择见[编程数据与溯源](programming-data.md)。

验收时用同一任务、预算和固定回复分别驱动两条路径，比较动作序列、预算扣减、候选摘要与独立判定。另测并发会话隔离、重复回复、取消和截断。模拟批量采样与真实模型训练分开报告。
