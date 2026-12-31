# LightningArena 新人学习指南

本指南跟随现有 OJ 与出题后台的源码。准备参与自主编程环境开发时，接着阅读
[V0.1 架构总览](../architecture/overview.md)和[实施路线](../roadmap/v0.1.md)。

LightningArena 面向自主编程智能体的训练与评测。本指南讲解当前可运行的算法练习、
沙箱评测、AI 辅助和出题流程。仓库级任务以及与 LightningMind、LightningLab 的协作仍在规划中。

欢迎来到 LightningArena。这组文档不是按代码目录写成的百科全书，而是一条可以实际走完的学习路线：先把产品跑起来并完成一次提交，再建立系统地图，然后追核心链路、做第一次小改动，最后进入 AI、多智能体和生产运维等专题。

如果你刚加入项目，请从 [00-first-day.md](00-first-day.md) 开始。不要先逐页通读所有源码，也不需要在第一天理解 Redis 恢复、多智能体评估或所有前端状态。

## 交互式系统导览

静态图负责让文档在 GitHub、纯文本阅读和打印时仍然完整；仓库内还提供
[交互式系统导览](interactive/index.html)，逐个点击节点查看输入、状态变化、设计原因和源码入口。
它是独立开发者文档，不进入 LightningArena 顶部导航、生产前端 bundle 或 API 路由。

最简单的方式是直接用浏览器打开 `docs/project-guide/interactive/index.html`。完整启动说明见
[交互式导览 README](interactive/README.md)。如果浏览器对 `file://` 源码展示有限制，可以
从仓库根目录运行：

```bash
uv run python -m http.server 8765 --bind 127.0.0.1
```

然后打开
[http://127.0.0.1:8765/docs/project-guide/interactive/](http://127.0.0.1:8765/docs/project-guide/interactive/)。
这个临时服务只用于本地学习，不应暴露到公网。

交互页包含系统地图、判题步进、数据关系和 Agent 质量四个主题。判题主题还可以切换正常
Submit、Run、Worker 离线和判题超时场景。源码卡片优先显示仓库相对路径、可复制的 `rg`
命令和本地文件入口，GitHub 只作为备用。页面底部保留完整文字路径，因此不依赖鼠标操作。

## 学完以后，你应该能做到什么

完成基础路线后，你应该能：

- 在本地启动 LightningArena，并完成“打开题库 → Run → Submit”的最小闭环。
- 说清 React、FastAPI、PostgreSQL、Redis、Judge Worker 和 Docker 各自负责什么。
- 从一个前端按钮追到 API、数据库、队列、沙箱和最终页面状态。
- 知道 Function mode、ACM mode、公开用例和隐藏用例的边界。
- 找到一个小改动应落在哪一层，并运行与改动匹配的测试。
- 遇到 `pending`、`judging` 或页面不更新时，先检查正确的组件。

AI 出题、多智能体评估和生产部署属于进阶目标，不是新人进入项目的前置条件。

## 先选你的起点

| 你的情况 | 从哪里开始 | 第一阶段可以先跳过 |
| --- | --- | --- |
| 第一次接触全栈项目 | [00. 第一天上手](00-first-day.md) | 不跳过 |
| 已经能运行项目，只想理解代码 | [01. 整体架构](01-architecture.md) | `00` 的安装部分 |
| 准备修一个后端或判题问题 | [02. 判题链路](02-judge-pipeline.md) | AI 专题 |
| 准备改页面或交互 | [05. 前端导览](05-frontend-tour.md) | 多智能体专题 |
| 准备维护出题 Agent | 先读 [04. AI 安全](04-ai-and-safety.md)，再读 `08` 和 `09` | 前端细节，但不能跳过安全边界 |
| 只需要快速介绍项目 | [10. 项目讲解速查](10-project-explainer.md) | 实现细节，之后按追问回看 |

## 推荐学习路线

### 阶段 0：先获得一次成功体验（30–60 分钟）

读 [00-first-day.md](00-first-day.md)，完成下面三个动作：

1. 启动或访问 LightningArena。
2. 打开一道题，分别执行一次 Run 和 Submit。
3. 用浏览器或 `curl` 确认 health API 可用。

这一阶段只需要知道“系统能工作”和“Run/Submit 不一样”。如果环境启动失败，先查
[06. 运行与排障](06-ops-and-testing.md)，不要带着损坏的环境继续读代码。

### 阶段 1：建立系统地图（约 1 小时）

1. 读 [01. 项目整体架构](01-architecture.md)，只记组件职责和请求方向。
2. 快速浏览 [05. 前端导览](05-frontend-tour.md) 的结构图、API client 和工作台章节。
3. 回到产品页面，把看到的题库、工作台和提交结果对应到文档中的组件。

完成标志：不看文档也能画出这条主线：

```text
Browser → FastAPI → PostgreSQL / Redis → Judge Worker → Docker
   ↑                         │
   └──── WebSocket/polling ──┘
```

### 阶段 2：追一次核心请求（1–2 小时）

1. 按 [02. 判题链路](02-judge-pipeline.md) 的“第一遍只读主线”追一次 Submit。
2. 读 [03. 数据模型与题目模式](03-data-and-problem-modes.md)，把 `Problem`、
   `TestCase`、`Submission` 和 `TestCaseResult` 接到刚才的链路上。
3. 第二遍再看 heartbeat、retry、dead-letter、pending reclaim 和 Function mode 包装。

完成标志：你能解释一条提交为什么先是 `pending`，何时变成 `judging`，结果写在哪里，
以及为什么普通用户看不到隐藏用例内容。

### 阶段 3：完成第一次安全改动（1–2 小时）

读 [07. 第一次贡献](07-first-contribution.md)，选择一个低风险任务，走完：

```text
定位入口 → 找相邻测试 → 做最小修改 → 运行局部检查 → 运行交付检查 → 更新文档
```

这一阶段的目标不是做大功能，而是熟悉仓库的反馈循环和安全边界。

### 阶段 4：按职责进入专题

基础路线完成后再选择专题，不必全部一次学完：

- 前端：继续深读 [05. 前端导览](05-frontend-tour.md)。
- 后端与判题：深读 [02. 判题链路](02-judge-pipeline.md) 和
  [06. 运行、测试、部署与排障](06-ops-and-testing.md)。
- 数据与题目模式：深读 [03. 数据模型与题目模式](03-data-and-problem-modes.md)。
- 学习者 AI：读 [04. AI 接入与安全边界](04-ai-and-safety.md)。
- 管理员出题：先读 `04`，再读
  [08. 管理员 Agent 与题解可视化](08-admin-agent-and-visualization.md)。
- 多智能体质量：在理解 `08` 后读
  [09. 多智能体编排与自评估](09-multi-agent-and-evaluation.md)。

### 阶段 5：复述与查漏（30 分钟）

最后用 [10. 项目讲解速查](10-project-explainer.md) 复述项目。如果某个问题只能背结论、
不能解释数据如何流动，就回到对应章节再追一次代码。

## 三种阅读深度

同一篇文档不需要一次读到最深。推荐分三遍：

| 深度 | 读什么 | 暂时不读什么 |
| --- | --- | --- |
| 第一遍：产品与主线 | 架构图、职责表、主流程、章节小结 | 行号、异常恢复、所有配置项 |
| 第二遍：代码跟读 | 函数入口、数据模型、状态变化、相邻测试 | 很少触发的生产故障分支 |
| 第三遍：专题维护 | 可靠性、安全、性能、运维和扩展点 | 与当前任务无关的专题 |

文档中的代码行号只是定位入口，不是稳定 API。行号失效时，搜索链接文字中的类名或
函数名，例如：

```bash
rg -n "class SubmissionService|def push_task|def execute" backend
```

## 章节地图

| 章节 | 新人问题 | 建议时间 | 前置章节 |
| --- | --- | ---: | --- |
| [00-first-day.md](00-first-day.md) | “怎么先看到项目正常工作？” | 30–60 分钟 | 无 |
| [01-architecture.md](01-architecture.md) | “组件分别做什么？” | 30 分钟 | `00` |
| [02-judge-pipeline.md](02-judge-pipeline.md) | “一次提交经历了什么？” | 60–90 分钟 | `01` |
| [03-data-and-problem-modes.md](03-data-and-problem-modes.md) | “数据如何关联？两种题型如何共存？” | 45–60 分钟 | `01`、`02` 主线 |
| [04-ai-and-safety.md](04-ai-and-safety.md) | “AI 能看到什么，不能看到什么？” | 45 分钟 | `01`、`03` |
| [05-frontend-tour.md](05-frontend-tour.md) | “页面状态和请求在哪里？” | 45–60 分钟 | `00`、`01` |
| [06-ops-and-testing.md](06-ops-and-testing.md) | “怎么测试、部署和排障？” | 按需 | `00`、`01` |
| [07-first-contribution.md](07-first-contribution.md) | “第一次改代码怎么降低风险？” | 60–120 分钟 | 基础路线 |
| [08-admin-agent-and-visualization.md](08-admin-agent-and-visualization.md) | “出题 Agent 如何校验、审批和可视化？” | 60–90 分钟 | `04` |
| [09-multi-agent-and-evaluation.md](09-multi-agent-and-evaluation.md) | “多个 Agent 如何分工和自评估？” | 60–90 分钟 | `08` |
| [10-project-explainer.md](10-project-explainer.md) | “如何把项目讲清楚？” | 20–30 分钟 | 基础路线 |

## 学习检查表

建议把下面内容复制到自己的笔记，每完成一项就打勾：

- [ ] 我完成过一次 Run 和一次 Submit。
- [ ] 我知道 API、Redis、Worker、Docker 和 PostgreSQL 的职责边界。
- [ ] 我能从 `judge(runOnly)` 追到 `JudgeTask.execute`。
- [ ] 我能说出 Run 与 Submit、Function 与 ACM 的区别。
- [ ] 我知道隐藏用例在哪几层被保护。
- [ ] 我找到过一个后端测试和一个前端测试。
- [ ] 我完成过一次最小改动并通过相应检查。
- [ ] 我知道什么时候要更新 Alembic、README 和教学文档。
- [ ] 我能用两分钟讲清项目主线。

## 卡住时怎么处理

先判断问题属于哪一层，再缩小范围：

| 现象 | 第一检查点 |
| --- | --- |
| 页面打不开 | `docker compose ps`、API health、浏览器 Network |
| 题目列表为空 | seed 数据、`GET /api/v1/problems`、API 日志 |
| 提交一直 `pending` | Redis、Judge Worker heartbeat、队列 |
| 提交一直 `judging` | Worker active task、Docker judge、hard timeout |
| 最终结果有了但页面不更新 | WebSocket relay、polling fallback |
| AI 不可用 | provider profile；核心 OJ 不依赖 AI |
| Agent 长时间 `running` | `agent-worker`、Agent stream、模型 provider |

完整命令和故障树见 [06. 运行、测试、部署与排障](06-ops-and-testing.md)。

## 术语速查

| 术语 | 在 LightningArena 中的含义 |
| --- | --- |
| OJ | Online Judge，在线评测系统。 |
| Run | 只运行公开样例或用户自定义公开输入。 |
| Submit | 使用正式用例集判题；隐藏用例只返回安全聚合结果。 |
| Worker | 从 Redis Streams 消费后台任务的进程。 |
| Sandbox | 执行不可信用户代码的受限 Docker 容器。 |
| Function mode | 用户只写目标函数，后端生成输入输出包装。 |
| ACM mode | 用户写完整 stdin/stdout 程序。 |
| verdict | `ac`、`wa`、`tle`、`ce` 等判题结论。 |
| fallback | 主路径不可用时的备用路径；生产判题不会回退到 API 进程。 |

## 必须一直记住的三条边界

1. 生产代码不能用宿主机 `subprocess` 执行用户代码。
2. 隐藏用例不能进入普通 UI、日志、教学文档或学习者 AI prompt。
3. 管理员 Agent 生成的是草稿；通过校验后仍要人工批准才会发布。
