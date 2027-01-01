# LightningArena 架构总览

[文档导航](../README.md) · [领域术语](terminology.md) · [架构决策](../decisions/README.md) · [V0.1 验收](../roadmap/v0.1.md) · [V0.2 验收](../roadmap/v0.2.md)

**V0.1 已有[可运行实现](learning.md)。** 仓库基线为 `lightningarena-before-refactor`
（`055c5cb`）。基线的 Python 包版本已经是 `0.1.0`，判断能力是否可用请看
[实施进度](../CODEX_PROGRESS.md) 和实际测试证据。

## 一次提交应能回答三个问题

1. 给定同一份任务，换掉模型、Agent 或上下文策略，哪项变化带来了收益？
2. 拿到最终代码或补丁后，能否在不再调用模型的情况下独立验证它？
3. 一次失败来自候选代码、决策、模型服务、预算限制，还是执行基础设施？

因此设计以**可独立交互的环境**和**可重新评测的候选成果**为核心。
内置 Coding Agent 提供可替换的研究基线。现有人员使用的 OJ、出题后台和新 SDK 共享执行与判题语义。

| 层次 | 范围 |
| --- | --- |
| A · V0.1 交付 | 固定任务版本，Python 算法题与预装依赖的小型 Python 仓库，多轮修复，独立验收，单机有限并发 |
| B · 架构目标 | 自主软件工程，支持复杂仓库、构建与服务。工作区、工具权限、运行时生命周期可分别演进 |
| C · 长期方向 | 通用编程执行，面向多模态文件、数据分析、科学计算与研究工作负载 |

## 三个项目如何协作

**V0.2 已在 Arena 实现[编程数据与溯源](programming-data.md)、[会话与推理](session-and-inference.md)和[模型配对评测](../guide-comparison.md)。** Mind 真实训练和 Lab 自动编排尚未联调，边界见[三项目协作与验收](lightning-integration.md)。

例如要研究“允许三轮修复是否比一次生成更有效”，Lab 选择任务、重复次数、对照变量和下一轮假设。
Arena 按给定配置运行，返回成功率、失败归因、资源消耗及可追溯的候选。
Mind 提供带版本的模型推理，决定如何把获准使用的轨迹转换为训练样本并更新模型。

| 项目 | 对外约定 | 由自身负责 |
| --- | --- | --- |
| LightningArena | 授权编程样本、任务、环境交互、轨迹、候选和独立评测事实 | 数据验证、Agent 决策、执行隔离和实验记录 |
| LightningMind | 模型或推理端点、模型版本、可获得的推理元数据 | 推理调度、采样、训练奖励与损失计算、参数更新 |
| LightningLab | 实验计划与策略配置，消费结构化结果 | 研究假设、数据配比、奖励策略设计、统计分析与后续决策 |

V0.1 可以离线使用脚本 Agent 或模拟模型，不依赖另两个项目的服务、代码或数据库。
真实不可信代码的执行始终需要可用的 Docker。

## 当前系统与要保留的行为

```mermaid
flowchart LR
    UI["React 工作台"] --> API["FastAPI"]
    API --> DB[("PostgreSQL")]
    API --> Q[("Redis Streams")]
    Q --> JW["Judge Worker 与受监督子进程"]
    Q --> AW["出题 Worker"]
    JW --> J["JudgeTask"]
    AW --> P["ProblemAuthoringAgentService"]
    API --> P
    P --> M["模型 Provider"]
    P --> S["SandboxExecutor"]
    J --> S
    J --> DB
    S --> D["临时 Docker 容器"]
    J --> R["Redis Pub/Sub"]
    R --> API
    API -->|"WebSocket 与轮询"| UI
```

- [Run 与 Submit](../../backend/services/submission_service.py#L43) 分开记账。公开运行允许自定义输入，正式提交使用可信用例并更新统计。保留权限、双语、历史记录和实时进度。
- [判题 Worker](../../backend/worker/judge_worker.py) 负责监督、超时与清理。
  [消费者](../../backend/worker/tasks/consumer.py#L112) 处理重复消息和持久化终态。队列恢复、重试及死信继续属于平台。
- [出题服务](../../backend/services/problem_authoring_agent.py#L600) 保留规划、审查、变异检测、质量门禁、定向修复与人工审核。出题记录和解题 Episode 分开管理。

## 目标系统

下图中的实线表示调用或数据传递，虚线表示可选接入。Web 和 Worker 现有接口逐步迁移，
V0.1 的新增入口优先落在 SDK 和 CLI。

```mermaid
flowchart TB
    CLI["arena CLI"] --> SDK["Python SDK"]
    Research["外部实验或采样器"] -.-> Session
    Web["人类工作台与管理后台"] --> API["FastAPI"]
    API --> DB[("PostgreSQL")]
    API --> Queue["Redis Streams"]
    Queue --> Worker["平台 Worker"]
    Worker --> Adapter["backend 适配器"]

    subgraph Package["lightningarena"]
        SDK --> Runner["EpisodeRunner"]
        Session["Session 分步采样"] --> Runner
        SDK --> Data["编程数据与发布版本"]
        Data --> Public
        Data --> Export["授权的 SFT 导出"]
        SDK -->|"直接交互"| Env["Environment"]
        Runner --> Agent["Agent 与模型客户端"]
        Runner -->|"Action / Observation"| Env
        Env --> Tools["受控工具"]
        Tools --> WS["Workspace"]
        Tools --> Runtime["Docker Runtime"]
        Runner -->|"冻结允许交付的变更"| Candidate["Candidate"]
        Candidate --> Eval["独立 Evaluator"]
        Eval -->|"新环境"| Runtime
        Eval --> Result["判定与奖励"]
        Runner --> Trace["轨迹与运行清单"]
    end
    Adapter -.-> Runner
    Adapter -->|"已有提交可直接判题"| Eval
    Public["公开任务快照"] --> Env
    Private["私有验收定义"] --> Eval
    Result --> Trace
```

**两条捷径很重要。** 外部采样器能绕过内置 Agent，自己控制环境交互。
人类已经提交的代码能绕过 Agent Loop，直接进入判题。两条路径都执行同样的资源限制与私有数据访问规则。

## 从重构前基线迁移了什么

| 重构前的实现与约束 | 当前分工 | 保留的外部契约 |
| --- | --- | --- |
| [CLI](../../lightningarena/cli.py) 转发现有脚本，[主依赖](../../pyproject.toml) 包含 Web、数据库和 Redis | 分离 SDK 依赖与平台可选依赖，延迟加载管理命令 | `arena benchmark`、`report`、`create-admin` 及旧导入路径 |
| [JudgeTask](../../backend/worker/tasks/judge_task.py#L127) 同时查库、执行、判定、写库和发布进度 | 抽出无 ORM 的用例视图、执行、比较和汇总，平台负责数据转换及副作用 | 公开运行、正式提交、既有计分、去重、隐藏信息过滤 |
| [出题校验](../../backend/services/problem_authoring_agent.py#L562) 与 [判题](../../lightningarena/evaluation/algorithm.py) 重复比较输出 | 先用相同输入锁定行为，再共享比较器 | 既有 JSON、字符串及多语言题型语义 |
| [函数包装](../../lightningarena/evaluation/function_mode.py) 和 [输入输出视图](../../backend/services/problem_service.py#L317) | 迁到算法任务边界，保持 `acm` 与 `both` 的读写兼容 | 题目、草稿、前端存储和 API 的旧值仍能使用 |
| [执行器](../../lightningarena/runtime/docker.py) 面向单文件，进程成功与判题成功共用标记 | 分离进程事实、题目判定和奖励。隔离策略统一，容器生命周期按任务选择 | Docker 执行、现有语言支持、超时清理 |
| [出题 Worker](../../backend/worker/agent_worker.py) 直接导入 API 私有函数 | 将后台用例移至[应用服务](../../backend/services/authoring_jobs.py)，API 与 Worker 分别调用 | 服务端角色检查、出题队列、审核记录与 SSE |
| [当前模型请求](../../backend/ai/providers/openai_compatible.py#L19) 主要接收两段字符串 | 提取可组合消息与模型客户端，旧出题及讲解模板通过适配层继续工作 | 现有模型配置、语言偏好、公开信息限制 |

保留现在可用的 UI 和数据库。训练图谱、讨论和教学可视化继续维护，完整实验控制台、任意终端、
分布式调度、多 Agent 解题、真实音视频推理和模型训练均放在后续阶段。

## 继续阅读

1. [核心设计](core-design.md) 解释依赖方向、调用入口和并发边界。
2. [交互环境与运行时](environment.md) 跟随两个任务从初始快照到最终验收。
3. [Coding Agent](coding-agent.md) 解释每轮模型看到了什么、如何选择工具及从错误中恢复。
4. [数据与评测](data-and-evaluation.md) 说明哪些内容可导出、哪些结果能重现。
5. [实施路线](../roadmap/v0.1.md) 列出各阶段可以检查的退出条件。
