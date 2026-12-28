# 01. 项目整体架构

LightningArena 是 Lightning 系列的自主编程智能体训练与评测平台。当前版本聚焦算法练习与在线判题，包含题库、账号、提交队列、Docker 沙箱、实时判题进度、AI 辅助解释和管理员出题流程。仓库级任务及与 LightningMind、LightningLab 的协作仍在规划中。

## 阅读导航

- **建议前置**：[00. 第一天上手](00-first-day.md)，至少体验一次 Run 和 Submit。
- **建议时间**：第一遍 20–30 分钟。
- **第一遍重点**：运行时组件、职责表、请求方向。
- **第二遍再看**：目录分层、Compose 配置和具体代码行号。

读完后，应能回答“一个现象应该先去哪个组件定位”，而不是只会背技术栈。

## 一句话讲清楚

LightningArena uses a FastAPI backend, PostgreSQL persistence, Redis Streams based judge queue, Docker sandboxed code execution, and a React/Vite frontend to provide a LeetCode-like practice workflow with AI assistance that does not expose hidden tests. Admins can generate original drafts or import pasted external material into rewritten, validated problem drafts before publishing.

中文表达：

LightningArena 用 FastAPI 提供 API，PostgreSQL 保存题目和提交，Redis Streams 解耦异步判题，Worker 通过 Docker 沙箱执行用户代码，React 前端提供题库和工作台。AI 可以基于公开样例和聚合判题结果做解释，也可以在管理员流程里生成原创题目或把粘贴的外部材料重写成草稿，但隐藏用例和导入原文都有明确边界。

## 运行时组件

![LightningArena 总体运行架构](assets/architecture.svg)

这张静态图只保留组件职责和主要边界，避免把普通 API、判题、Agent 和状态回传全部画成
交叉线。需要单独高亮每个组件并定位本地源码时，打开仓库内
[交互式系统导览](interactive/index.html) 的“系统地图”主题。

读图时注意：API 到 PostgreSQL 是常规业务数据读写；API 到 Redis 是判题与 Agent
任务调度、worker heartbeat 检查和状态 relay；学习者 AI provider 调用由 API 里的
`AIService` 发起，长时间的管理端多智能体调用由 Agent Worker 发起。Judge Worker
不调用 AI，它只访问 PostgreSQL 和 Docker 写入判题结果。

## 组件职责速览

| 组件 | 主要负责 | 不负责 |
| --- | --- | --- |
| React 前端 | 页面状态、代码编辑、Run/Submit 操作、WebSocket/polling 展示结果 | 判题安全、管理员权限最终判断 |
| FastAPI API | 鉴权、业务入口、数据读写、提交入队、AI prompt 安全上下文 | 长时间执行用户代码 |
| PostgreSQL | 持久保存用户、题目、用例、提交、结果、草稿 | 任务调度和实时推送 |
| Redis | judge/agent stream、dead-letter stream、worker heartbeat、状态 pub/sub | 作为业务事实来源长期保存结果 |
| Judge Worker | 消费判题任务、监督 judge child、写判题结果、发布进度 | 调用 AI 或服务普通 HTTP 请求 |
| Agent Worker | 消费管理端 Agent 工作流，调用模型、验证器和 Docker 沙箱 | 直接发布草稿或绕过人工审批 |
| Docker sandbox | 在受限容器里运行不可信代码 | 决定业务权限或题目可见性 |
| AI provider | 生成解释、提示、审查和管理员草稿 | 直接读取数据库或隐藏用例 |

新人定位问题时先问“这个问题属于哪个组件的职责”。例如提交一直 pending，优先看 Redis、Worker 和提交调度；题目详情字段缺失，优先看 API schema、service 和数据库模型；页面状态不更新，优先看前端 query、WebSocket 和 polling。

## 后端分层

后端目录不是随意堆代码，而是按职责分层：

- `backend/api/`：HTTP 和 WebSocket 路由，只做鉴权、参数接收、状态码和响应模型。
- `backend/services/`：业务逻辑，比如提交、题目、队列、Function mode 包装、出题/导入 Agent。
- `backend/worker/`：Judge Worker 和 Agent Worker，分别消费 Redis Streams 任务。
- `backend/sandbox/`：Docker 沙箱和语言运行命令。
- `backend/models/`：SQLAlchemy 表模型。
- `backend/schemas/`：Pydantic 请求/响应结构。
- `backend/ai/`：AI provider、prompt、响应 schema 和安全上下文构造。
- `backend/core/`：配置、数据库、安全、语言枚举等基础设施。

FastAPI 应用入口在 [backend/main.py:39](../../backend/main.py#L39)。路由统一挂载在 `/api/v1` 下，WebSocket 单独挂载在 `/ws/judge/{submission_id}`。看 [backend/main.py:93](../../backend/main.py#L93) 可以快速知道后端暴露了哪些模块。

## 前端分层

前端是 Vite + React + TypeScript，`App` 入口在 [frontend/src/main.tsx:5976](../../frontend/src/main.tsx#L5976)，核心刷题工作台在 [frontend/src/main.tsx:1558](../../frontend/src/main.tsx#L1558)。当前项目选择单入口状态组织主要视图，但会用 `React.lazy` 按需加载重组件：

- 题库页：搜索、筛选、卡片/列表布局。
- 工作台：题面、代码编辑器、公开运行输入、结果面板、判题时间线、AI Copilot。
- 训练图谱：React Flow 知识点图。
- 认证和设置页：登录注册、语言/主题/资料。
- 管理后台：用户、题目、用例、官方解法、AI 原创出题草稿和导入题目草稿。

Monaco editor、Shiki 代码高亮、React Flow 图谱、xterm 判题时间线、AI 面板、运行结果面板、认证页和设置页都不是首屏同步依赖。它们在 [frontend/src/main.tsx:146](../../frontend/src/main.tsx#L146) 附近声明为 lazy component，并由各自页面或 tab 按需加载。

公共 API client 在 [frontend/src/lib/api.ts:524](../../frontend/src/lib/api.ts#L524)，题目模式和 starter code 在 [frontend/src/lib/problemModes.ts:935](../../frontend/src/lib/problemModes.ts#L935)，前端 locale registry、本地化文案和搜索在 [frontend/src/lib/i18n.ts:5](../../frontend/src/lib/i18n.ts#L5)。后端也有对应的 locale registry 和请求校验，见 [backend/core/locales.py:5](../../backend/core/locales.py#L5)。

## Docker Compose 拓扑

本地完整环境由 `docker-compose.yml` 管理：

- `postgres`：PostgreSQL 14，保存持久业务数据。
- `redis`：Redis 7，保存 judge stream、dead-letter stream、pub/sub 状态消息。
- `api`：FastAPI + 静态前端 dist，连接 DB、Redis、Docker socket。
- `worker`：消费 Redis judge stream，用 parent/child 模式监督单个判题任务，并调用 Docker 沙箱执行代码。
- `agent-worker`：消费 Redis agent stream，执行规划、作者、两个 critic、评估、修复和草稿持久化。
- `judge-runtime`：构建 `lightningarena-judge:latest` 镜像，提供多语言运行环境。

Compose 里 API 设置 `ARENA_JUDGE_ASYNC=true`，表示提交优先进入 Redis 异步队列。对应代码配置在 [backend/core/config.py:33](../../backend/core/config.py#L33)，Compose 环境变量在 [docker-compose.yml:49](../../docker-compose.yml#L49)。

## 请求如何进入系统

常规 HTTP 请求流程：

- React UI 发起 `GET /api/v1/problems`。
- FastAPI route 接收请求并创建 service。
- Service layer 通过 SQLAlchemy 查询 PostgreSQL。
- Service 把 ORM 数据转换成 Pydantic 响应数据。
- FastAPI 返回 JSON 给前端，前端由 TanStack Query 缓存和渲染。

提交请求会更复杂，因为它还会经过 Redis、Worker、Docker 和 WebSocket。这个核心链路在 [02-judge-pipeline.md](02-judge-pipeline.md) 单独讲。

## 关键设计取舍

1. **异步判题**：判题可能慢，不能阻塞 API 进程。Redis Streams 提供 consumer group、ack、pending reclaim 和 dead-letter 的基础能力。
2. **Docker 沙箱**：用户代码不可信。生产路径使用 Docker SDK 创建受限容器，禁网、限制内存、限制进程数、丢弃 capabilities。
3. **双模式题目**：Function mode 更像 LeetCode，ACM mode 更像传统 OJ。后端统一把它们转成可执行的 stdin/stdout 程序再判题。
4. **WebSocket-first + polling fallback**：实时体验用 WebSocket；如果事件丢失，前端轮询提交详情补齐最终状态。
5. **AI 安全上下文**：AI 只看到公开样例、用户代码、公开用例结果和隐藏失败的摘要，不看到隐藏输入、期望输出、实际输出。
6. **导入题目不直接发布**：外部题面、样例和解法只能进入管理员草稿元数据；AI 必须重写题面、样例解释和官方解法，草稿仍要走校验和人工批准。
7. **Locale registry**：前端不再用 `locale === "zh"` 这类二分判断扩展语言，而是从 `LOCALE_META`、`SUPPORTED_LOCALES`、`localeText`、`localeValue` 和后端 `validate_locale` 集中派生行为。

## 代码导航

- FastAPI app 初始化：[backend/main.py:39](../../backend/main.py#L39)
- 路由挂载：[backend/main.py:93](../../backend/main.py#L93)
- 启动 Redis 状态 relay：[backend/main.py:119](../../backend/main.py#L119)
- 配置入口：[backend/core/config.py:5](../../backend/core/config.py#L5)
- Compose 服务定义：[docker-compose.yml:1](../../docker-compose.yml#L1)
- 前端 App 入口：[frontend/src/main.tsx:5976](../../frontend/src/main.tsx#L5976)
- 前端 API client：[frontend/src/lib/api.ts:524](../../frontend/src/lib/api.ts#L524)
- 前端 locale registry：[frontend/src/lib/i18n.ts:5](../../frontend/src/lib/i18n.ts#L5)
- 后端 locale registry：[backend/core/locales.py:5](../../backend/core/locales.py#L5)
- 本地交互式系统导览：[docs/project-guide/interactive/index.html](interactive/index.html)

## 讲解口径

当别人问“架构是什么”时，不要只列技术栈。建议按这个顺序回答：

1. 用户在 React 工作台写代码并点击 Run 或 Submit。
2. FastAPI 鉴权后创建 Submission 记录。
3. 如果异步判题可用，API 把任务写入 Redis Streams。
4. Worker parent 使用 consumer group 取任务，为单个任务启动 judge child；child 通过 Docker SDK 创建沙箱容器运行代码。
5. 判题结果写回 PostgreSQL，同时通过 Redis Pub/Sub 发进度。
6. API relay 把状态推到 WebSocket；前端也保留 polling fallback。
7. AI 功能只读取安全过滤后的提交上下文。

## 本章检查点

- 页面变慢时，为什么不能直接断定是 FastAPI 慢？
- PostgreSQL 和 Redis 在系统里的职责有什么区别？
- Judge Worker 和 Agent Worker 为什么是两个独立角色？
- 为什么判题不能放进普通 API 请求里执行？

如果这些问题已经能用自己的话回答，继续读
[02. 判题链路](02-judge-pipeline.md)。第一次阅读只追正常 Submit，不必先研究失败恢复。
