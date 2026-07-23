# FastOJ 项目深度教学指南

这组文档是给新人快速上手 FastOJ 用的。阅读顺序按“先全局、再链路、再细节、最后对外讲解”设计，目标不是背代码，而是让你能解释每个关键设计为什么存在、请求如何流动、数据如何落库、哪里有安全边界。

如果只想快速把项目主线讲清楚，先读 [07-project-explainer.md](07-project-explainer.md)，再回来看判题链路和 AI 安全边界。

## 学习路线

如果是第一次读，建议先把每篇当成“流程说明”看，不要一开始就逐个点击代码锚点。第一遍只建立系统地图；第二遍从一个请求追到数据库、队列和前端状态；第三遍再打开锚点确认实现细节。

1. 先读 [01-architecture.md](01-architecture.md)：知道 FastOJ 是什么，服务如何部署，FastAPI、PostgreSQL、Redis、Worker、Docker 和 React 如何配合。
2. 再读 [02-judge-pipeline.md](02-judge-pipeline.md)：这是项目的核心链路，重点理解提交从前端到 Docker 沙箱再回到 WebSocket 的全过程。
3. 接着读 [03-data-and-problem-modes.md](03-data-and-problem-modes.md)：把表结构、题目模式、测试用例和提交结果串起来。
4. 然后读 [04-ai-and-safety.md](04-ai-and-safety.md)：讲清楚 AI 如何接入、学习者侧 AI 和管理员 Agent 的安全边界。
5. 再读 [05-frontend-tour.md](05-frontend-tour.md)：理解单页 React 应用、工作台状态、Admin Agent 工作区、API client、WebSocket/SSE 和 polling fallback。
6. 再读 [06-ops-and-testing.md](06-ops-and-testing.md)：知道如何启动、验证、部署、排障。
7. 重点读 [08-admin-agent-and-visualization.md](08-admin-agent-and-visualization.md)：系统理解出题/导入 Agent 的设计、运行记录、修复、审批、trace 清洗和题解可视化链路。
8. 接着读 [09-multi-agent-and-evaluation.md](09-multi-agent-and-evaluation.md)：理解多角色编排、混合质量门禁、变异测试、Agent Worker、回答自评估和长期指标。
9. 最后读 [07-project-explainer.md](07-project-explainer.md)：把前面的内容整理成一条可以对外讲清楚的项目主线。

## 半天上手路线

如果只安排半天熟悉项目，按下面顺序走：

1. 用 20 分钟读本页和 [01-architecture.md](01-architecture.md)，先知道每个进程负责什么。
2. 用 60 分钟读 [02-judge-pipeline.md](02-judge-pipeline.md)，只追一次 Submit，不急着理解每个 Redis 恢复分支。
3. 用 40 分钟读 [03-data-and-problem-modes.md](03-data-and-problem-modes.md)，重点分清 `Problem`、`TestCase`、`Submission`、`TestCaseResult`。
4. 用 40 分钟读 [05-frontend-tour.md](05-frontend-tour.md)，知道 `main.tsx` 怎么分段看。
5. 用 30 分钟读 [06-ops-and-testing.md](06-ops-and-testing.md)，把本地启动、最小验收和常见 pending/judging 排障记住。
6. 如果要讲管理后台或 AI 出题，用 45 分钟读 [08-admin-agent-and-visualization.md](08-admin-agent-and-visualization.md)，重点记住 run/session/step、草稿审批和可视化 spec 的边界。
7. 最后用 [07-project-explainer.md](07-project-explainer.md) 复述项目，检查自己是否能讲清主链路。

## 文档目录

| 文件 | 适合解决的问题 |
| --- | --- |
| [01-architecture.md](01-architecture.md) | “这个项目整体架构是什么？” |
| [02-judge-pipeline.md](02-judge-pipeline.md) | “一次提交到底发生了什么？” |
| [03-data-and-problem-modes.md](03-data-and-problem-modes.md) | “数据库怎么建模？Function mode 和 ACM mode 怎么兼容？” |
| [04-ai-and-safety.md](04-ai-and-safety.md) | “AI 接入在哪里？出题/导入 Agent 怎么避免泄露？” |
| [05-frontend-tour.md](05-frontend-tour.md) | “前端页面、工作台和 Admin 导入表单怎么组织？” |
| [06-ops-and-testing.md](06-ops-and-testing.md) | “怎么启动、测试、部署和排障？” |
| [07-project-explainer.md](07-project-explainer.md) | “如何用一条清晰主线讲 FastOJ？” |
| [08-admin-agent-and-visualization.md](08-admin-agent-and-visualization.md) | “管理员出题/导入 Agent、trace、审批和题解可视化是怎么设计的？” |
| [09-multi-agent-and-evaluation.md](09-multi-agent-and-evaluation.md) | “多智能体如何分工？自动评估如何与沙箱证据和人工反馈结合？” |

## 总体架构图

![FastOJ 总体运行架构](assets/architecture.svg)

这个图可以作为项目讲解的第一层：前端负责交互，API 负责鉴权和业务入口，数据库保存题目/提交/结果，Redis Streams 解耦异步判题，Worker parent 监督 judge child 调 Docker 沙箱执行用户代码，WebSocket 把进度推回页面，AI 服务只拿到安全上下文。

读图时注意三条容易混淆的线：API 访问 PostgreSQL 发生在题目查询、提交创建、鉴权、AI 上下文读取等持久化业务里；API 访问 Redis 主要发生在提交调度、worker heartbeat 检查和状态 relay；AI provider 调用由 API 进程里的 `AIService` 发起，Worker 不直接调用 AI。

## 如何用这些文档定位代码

新人读代码时建议先追一条真实请求，不要从文件树逐个点开。最短路径是：

1. 前端工作台 `Workspace` 的 `judge(runOnly)` 发起 Run 或 Submit。
2. `frontend/src/lib/api.ts` 的 `api.submit` 拼出 `/api/v1/submissions` 或 `/api/v1/submissions/run`。
3. 后端 route 进入 `SubmissionService`，创建 `Submission` 并决定入队还是 inline fallback。
4. `QueueService` 把任务写入 Redis Streams，Worker parent/child 消费任务。
5. `JudgeTask` 调 `SandboxExecutor` 跑 Docker 容器，写 `TestCaseResult`，再经 Redis status relay 推到 WebSocket。

文档里的链接尽量锚到类、函数或关键语句的第一行。行号是当前版本的入口定位，不是稳定 API；如果后续代码移动，优先搜索链接文字里的函数名或类名。

## 术语速查

| 术语 | 在 FastOJ 里是什么意思 |
| --- | --- |
| OJ | Online Judge，在线评测系统。 |
| Run | 公开运行，只跑公开样例或用户自定义公开输入，不触碰隐藏用例。 |
| Submit | 正式提交，走完整用例集合；隐藏用例只返回聚合结果。 |
| Worker | 后台判题进程，从 Redis Streams 消费任务并调用 Docker 沙箱。 |
| Sandbox | Docker 受限容器，用来执行不可信用户代码。 |
| Function mode | 用户只写函数，后端包装成可执行 stdin/stdout 程序再判题。 |
| ACM mode | 用户写完整程序，自己处理 stdin/stdout。 |
| verdict | 最终判题结果，例如 `ac`、`wa`、`tle`、`ce`。 |
| fallback | 主路径不可用时的备用路径；生产环境不会把判题 fallback 到 API 进程。 |

## 代码导航

- FastAPI 路由注册：[backend/main.py:93](../../backend/main.py#L93)
- API 启动时开启 Redis 状态 relay：[backend/main.py:119](../../backend/main.py#L119)
- 提交服务入口：[backend/services/submission_service.py:43](../../backend/services/submission_service.py#L43)
- Redis 队列服务：[backend/services/queue_service.py:15](../../backend/services/queue_service.py#L15)
- Worker 消费任务：[backend/worker/tasks/consumer.py:112](../../backend/worker/tasks/consumer.py#L112)
- 判题执行核心：[backend/worker/tasks/judge_task.py:127](../../backend/worker/tasks/judge_task.py#L127)
- Docker 沙箱执行：[backend/sandbox/executor.py:92](../../backend/sandbox/executor.py#L92)
- 前端工作台入口：[frontend/src/main.tsx:1558](../../frontend/src/main.tsx#L1558)
- 管理员 Agent API：[backend/api/admin_agent.py:88](../../backend/api/admin_agent.py#L88)
- 管理员 Agent Service：[backend/services/problem_authoring_agent.py:430](../../backend/services/problem_authoring_agent.py#L430)
- 题解可视化入口：[frontend/src/components/AlgorithmVisualizer.tsx:381](../../frontend/src/components/AlgorithmVisualizer.tsx#L381)

## 阅读建议

阅读代码时不要从文件树逐个打开。更高效的顺序是：

1. 从一次“点击提交”开始追链路。
2. 看到数据写入时去看模型。
3. 看到模式判断时去看 Function/ACM 包装。
4. 看到安全相关分支时停下来确认隐藏用例是否可能被传到 UI、日志或 AI。
5. 最后回到测试，确认关键边界有回归覆盖。

每篇文档里的代码行号只是定位入口，不是要背诵的数字。如果代码后续继续移动，优先确认函数名、类名和职责是否仍然一致。

## 讲解优先级

建议最终能讲清楚：

- 为什么生产判题使用 Docker，不使用宿主机 `subprocess`。
- 为什么 Redis Streams 比简单队列更适合这个场景。
- Function mode 如何把“用户写函数”转换成“沙箱里可执行的 stdin/stdout 程序”。
- 隐藏用例在 API、WebSocket、AI prompt 中如何被隔离。
- 导入题目 Agent 如何保存原文、重写题目并只把原文留在管理员草稿元数据里。
- 管理员 Agent 为什么要保留 run/session/step trace，以及 trace 如何清洗敏感字段。
- 题解可视化为什么优先使用题目级 Agent spec，再回退到题目定制和通用模板。
- Worker 不在线时，开发 fallback 和生产 503 边界如何保护 API 服务。
- 如果继续迭代，你会如何做自动化浏览器验收、队列可观测性、Worker 横向扩展和更彻底的前端页面级拆分。
