# 05. 前端导览

LightningArena 前端是 React + TypeScript + Vite。它不是多页面路由应用，而是在一个 App 里维护当前 view，并根据 view 渲染题库、工作台、图谱、认证、设置和管理后台。

## 阅读导航

- **建议前置**：[00. 第一天上手](00-first-day.md) 和
  [01. 项目整体架构](01-architecture.md)。
- **建议时间**：第一遍 45 分钟。
- **第一遍重点**：题库、工作台、API client、`judge(runOnly)`、状态回传。
- **第二遍再看**：i18n、AdminPage、懒加载、缓存和可视化。

不要从 `main.tsx` 第一行顺序读到最后。先在页面复现一个动作，再按本章给出的入口跳读。

## 前端结构总览

![前端状态和数据流](assets/frontend-flow.svg)

图把“页面选择”“Workspace 本地交互状态”和“服务端数据/实时状态”分开。AI 提示可以基于
题目和当前代码，不要求已经有提交；解释和审查则可以额外使用当前 submission 的安全终态。
开发者交互导览位于 `docs/project-guide/interactive/index.html`，不属于产品 `App` 的 view，
也不会进入生产前端 bundle。

主入口 `App` 在 [frontend/src/main.tsx:5976](../../frontend/src/main.tsx#L5976)，React root 在文件末尾创建。

## 怎么拆读 `main.tsx`

`frontend/src/main.tsx` 很大，第一次看时按职责跳读会更有效：

| 区域 | 入口 | 先看什么 |
| --- | --- | --- |
| 懒加载边界 | [frontend/src/main.tsx:146](../../frontend/src/main.tsx#L146) | 哪些重组件不会进入首屏同步 bundle。 |
| 题库页 | [frontend/src/main.tsx:619](../../frontend/src/main.tsx#L619) | 搜索、筛选、布局切换、题目选择。 |
| 工作台 | [frontend/src/main.tsx:1558](../../frontend/src/main.tsx#L1558) | 代码、语言、judge mode、提交状态、AI 状态。 |
| 提交和状态流 | [frontend/src/main.tsx:1867](../../frontend/src/main.tsx#L1867) | `judge(runOnly)` 和 `connectStatus`。 |
| 题目详情 dock | [frontend/src/main.tsx:2141](../../frontend/src/main.tsx#L2141) | 样例、官方提示、题解、讨论和提交轨迹。 |
| 题解与可视化入口 | [frontend/src/main.tsx:2467](../../frontend/src/main.tsx#L2467) | 题解底部“打开可视化”和独立 visualizer view。 |
| 管理后台工具函数 | [frontend/src/main.tsx:3156](../../frontend/src/main.tsx#L3156) | 管理端文案、Agent 状态、trace sanitize。 |
| Agent 会话时间线 | [frontend/src/main.tsx:3449](../../frontend/src/main.tsx#L3449) | run/session/draft/message 时间线、追问和重试。 |
| 导入题目表单 | [frontend/src/main.tsx:3804](../../frontend/src/main.tsx#L3804) | 原始材料、来源、模式、语言、模型选择。 |
| 管理后台页面 | [frontend/src/main.tsx:3841](../../frontend/src/main.tsx#L3841) | 用户、题目、草稿、Agent 会话。 |
| App 入口 | [frontend/src/main.tsx:5976](../../frontend/src/main.tsx#L5976) | view 切换、认证状态、主题和语言。 |

如果只追一次提交，先看 `Workspace`、`judge(runOnly)`、`connectStatus` 和 `frontend/src/lib/api.ts`；其他 UI 区块可以第二遍再看。

## App 级状态

`App` 维护这些关键状态：

- `view`：当前页面，包括 `library`、`workbench`、`graph`、`auth`、`settings`、`admin`。
- `selectedId`：当前题目 id。
- `locale`：当前界面语言，来自 `SUPPORTED_LOCALES`。
- `theme`：浅色或深色。
- `authenticated` 和 `currentUser`：登录状态和用户资料。

看 [frontend/src/main.tsx:5976](../../frontend/src/main.tsx#L5976)。`document.documentElement.lang` 由 [htmlLangForLocale](../../frontend/src/main.tsx#L5991) 设置，语言偏好会写 localStorage，并且登录后同步到账户。

## 国际化扩展点

长期扩展语言时，先改 [frontend/src/lib/i18n.ts:5](../../frontend/src/lib/i18n.ts#L5) 的 `LOCALE_META` 和文案表，而不是在组件里新增二分判断。关键规则：

- `SUPPORTED_LOCALES` 驱动设置页语言按钮和 starter 模板去重。
- `htmlLangForLocale` 驱动页面 `lang` 属性。
- `nextLocale` 驱动顶部快速切换按钮。
- `localeText` 和 `localeValue` 给 UI 文案和列表数据提供默认 locale 回退。
- 后端请求校验使用 [backend/core/locales.py:29](../../backend/core/locales.py#L29) 的 `validate_locale`，数据库旧值读取使用 `normalize_locale` 兜底。

## API client

API client 统一在 [frontend/src/lib/api.ts:524](../../frontend/src/lib/api.ts#L524)。它负责：

- 拼接 `API_BASE`。
- 附带 JWT。
- 解析 FastAPI 错误并做安全格式化。
- 用 Zod schema 校验重要响应。
- 提供问题、提交、AI、管理后台等方法。

提交入口和管理员导入入口都在这个 client 中；原创出题调用 [adminCreateProblemDraft](../../frontend/src/lib/api.ts#L633)，导入题目调用 [adminCreateProblemImport](../../frontend/src/lib/api.ts#L639)，Agent SSE 调用 [streamAdminAgentRun](../../frontend/src/lib/api.ts#L842)，WebSocket 创建在 [makeJudgeSocket](../../frontend/src/lib/api.ts#L907)。讨论区点赞/取消点赞只返回 `{ liked, like_count }` 这样的轻量结果，前端会把它合并回已有评论树，而不是把响应当作完整评论重新解析。

## 题库页

题库页入口：[frontend/src/main.tsx:619](../../frontend/src/main.tsx#L619)。

它做的事情：

- 调用 `api.problems` 获取题目。
- 支持关键词、难度、标签筛选。
- 支持卡片布局和传统 OJ 列表布局。
- 支持从训练图谱带 tag 回到题库。
- 用 `matchesLocalizedProblem` 支持中英文搜索。

本地化搜索入口：[frontend/src/lib/i18n.ts:589](../../frontend/src/lib/i18n.ts#L589)。

## 工作台是前端最重要的组件

`Workspace` 入口在 [frontend/src/main.tsx:1558](../../frontend/src/main.tsx#L1558)。它承担了刷题体验的核心状态：

- 当前代码。
- 当前语言。
- 当前 judge mode。
- AI 模型 profile。
- 左右面板宽度和打开状态。
- 当前提交和判题事件。
- public run cases。
- AI explain/review/hint/chat 状态。
- 当前题目和提交轨迹 query。

工作台顶部题目头部可以折叠。展开时展示练习台、题名、难度、标签、限制和最近结果；折叠后保留返回、题名、状态和展开按钮，把更多垂直空间留给代码区和运行结果。这个偏好写入 `lightningarena.workbenchHeaderCollapsed`，和左右面板宽度、打开状态一样属于本地工作台布局偏好。

左侧详情 dock 是学习材料区，不只是样例列表。它包含公开用例、官方提示、题解、判题时间线、提交轨迹和讨论。这里的“官方提示”是题目固定内容，接近 LeetCode 的 hint；它不依赖当前代码，也不调用 AI。

工作台的基本数据流：

上图下半部分就是工作台的数据流：用户动作进入 `judge(runOnly)`，再经 `api.submit` 到后端；提交创建后，`connectStatus` 同时连接 WebSocket 和 polling fallback，最终更新 JudgeTimeline、RunResultPanel 和 AI panel。

提交动作在 [frontend/src/main.tsx:1867](../../frontend/src/main.tsx#L1867)，状态连接在 [frontend/src/main.tsx:1914](../../frontend/src/main.tsx#L1914)。

## WebSocket-first + polling fallback

前端不会只依赖 WebSocket。`connectStatus` 会同时：

1. 打开 WebSocket 接收 `pending`、`progress`、`result`。
2. 启动 interval polling 获取提交详情。
3. 如果 WebSocket 先收到 result，就停止 polling。
4. 如果 WebSocket 漏掉 result，polling 看到 `finished` 后补一个终态事件。

这让实时体验和最终一致性都更稳。

## RunResultPanel

`RunResultPanel` 展示公开运行输入、官方期望输出、用户实际输出和 diff。它只处理公开 run 的输入输出，不展示隐藏用例内容。自定义用例的删除控件在用例 tab 右上角，hover 或键盘聚焦时出现；重置使用回退箭头图标而不是文字 `R`。组件文件在 [frontend/src/components/RunResultPanel.tsx](../../frontend/src/components/RunResultPanel.tsx)，并通过 lazy component 按需加载。

## 题解可视化

题解不是只展示 Markdown。`OfficialSolution` 在题解底部放一个“打开可视化”入口，代码在
[frontend/src/main.tsx:2467](../../frontend/src/main.tsx#L2467)。用户进入独立
`visualizer` view 后，[VisualizerPage](../../frontend/src/main.tsx#L2507) 会重新获取题目详情，并渲染
[AlgorithmVisualizer](../../frontend/src/components/AlgorithmVisualizer.tsx#L381)。

可视化数据来源由 [getAlgorithmVisualization](../../frontend/src/lib/algorithmVisualizations.ts#L6939) 统一决策：

1. 优先使用正式题目返回的 `visualization`，也就是管理员 Agent 生成并发布的题目级 spec。
2. 如果没有题目级 spec，再使用 seed 题的题目定制 demo。
3. 如果仍没有，再按算法族回退到通用模板。

Agent spec 适配入口是 [externalVisualization](../../frontend/src/lib/algorithmVisualizations.ts#L483)。它会把后端
`state` 转成前端能渲染的数组、指针、窗口、DP 表、图、拓扑、并查集、bit rows、栈、队列和变量面板。

## AI Copilot Panel

AI 面板组件在 [frontend/src/components/AICopilotPanel.tsx:39](../../frontend/src/components/AICopilotPanel.tsx#L39)，由 `Workspace` 右侧栏渲染。它依赖当前 `submission`，并通过这些函数调用后端：

- explain：[frontend/src/main.tsx:1968](../../frontend/src/main.tsx#L1968)
- review：[frontend/src/main.tsx:1993](../../frontend/src/main.tsx#L1993)
- hint：[frontend/src/main.tsx:2011](../../frontend/src/main.tsx#L2011)
- chat：[frontend/src/main.tsx:2030](../../frontend/src/main.tsx#L2030)

工作台会在新题目、新提交、语言变化时清理旧 AI 状态，避免旧提交的解释出现在新提交上。AI 面板里的“解释”和“审查”是提交结果相关操作：“解释”优先说明最近一次 verdict、错误原因和下一步；“审查”更像代码 review，关注算法、边界和复杂度风险。“轻提示 / 方向提示 / 重提示”收在 `AI 提示` 折叠区里，它们是基于当前题目、语言和代码动态生成的个性化提示，不等同于左侧题目详情里的固定官方提示。

## Function/ACM starter

前端负责给用户展示 starter code：

- 支持语言列表：[frontend/src/stores/useAppStore.ts:5](../../frontend/src/stores/useAppStore.ts#L5)
- 判断题目支持模式：[frontend/src/lib/problemModes.ts:935](../../frontend/src/lib/problemModes.ts#L935)
- 生成 starter：[frontend/src/lib/problemModes.ts:977](../../frontend/src/lib/problemModes.ts#L977)

前端只是改善用户体验，真正的 Function mode 判题仍由后端包装和 Docker 沙箱执行。

工作台工具栏还提供代码补全开关。它写入 `lightningarena.completionEnabled`，并即时更新 Monaco quick suggestions、trigger-character suggestions、parameter hints 和 word-based suggestions；代码模板重置也使用同一套图标风格。

## AdminPage

管理后台入口在 [frontend/src/main.tsx:3841](../../frontend/src/main.tsx#L3841)。它覆盖：

- 用户与权限管理：账号列表、状态、角色、内容管理员权限和管理员重置密码。密码重置输入有显示/隐藏按钮，错误或成功反馈只显示在密码重置区域，避免全页提示挡住主要内容。
- 题目基础信息管理。
- 用例管理。
- 官方解法管理。
- AI 原创出题 Agent 草稿、校验、发布。
- 导入题目 Agent：来源链接、原始材料 textarea、适配要求、模式/语言/模型选择和导入为草稿，表单入口在 [frontend/src/main.tsx:3804](../../frontend/src/main.tsx#L3804)。
- Agent 会话工作区：左侧抽屉是出题/导入 session，中间是 run、step、draft 和追问时间线，右侧抽屉是草稿预览、编辑、重校验、生成官方解法和审批。
- Agent SSE：创建 run 后前端调用 [streamAdminAgentRun](../../frontend/src/lib/api.ts#L842) 合并 `snapshot`、`step`、`draft_ready` 和 `run_status` 事件。
- 导入草稿来源摘要：导入 chip、来源、原始材料长度、导入说明和管理员可折叠原文预览。

注意：前端是否显示 admin 页面不是安全边界。后端管理接口使用 `require_admin` 做服务端角色检查。

## 打包与懒加载

前端仍然是单入口状态驱动的 SPA，但重组件不会全部同步进入首屏 bundle。lazy component 声明在 [frontend/src/main.tsx:146](../../frontend/src/main.tsx#L146) 附近：

- `CodeEditor`：进入工作台编辑区时加载，Monaco 使用 ESM editor API、显式 `editor.worker` 和 LightningArena 支持语言贡献。
- `CodeBlock`：题解代码出现时加载，Shiki 使用 `shiki/core`，按实际语言动态加载 grammar 和 `github-dark` theme。
- `TrainingGraph`、`AlgorithmVisualizer`、`JudgeTimeline`、`AICopilotPanel`、`RunResultPanel`、`SubmissionTrail`、`AuthPage`、`SettingsPage`：按 view 或 tab 渲染时加载。

懒加载减少首屏下载，却可能把网络等待推迟到第一次打开工作台。LightningArena 因此在题目
卡片/列表行的 `pointerenter`、键盘 `focus` 和 `pointerdown` 上调用
`preloadWorkbenchModules`，提前拉取 Monaco、运行结果和 AI 面板。题库数据就绪后还会
安排一次 browser idle preload；如果 `NetworkInformation` 表示省流模式或 2G
连接，则跳过 idle preload，保持严格按需加载。预取 Promise 在模块级复用，失败后会
清空以允许下一次真实渲染重试。

题目详情和题解使用 60 秒 `staleTime`，提交轨迹使用 15 秒，题库列表使用 30 秒；
这样短时间返回页面时能复用数据，同时提交状态仍能较快更新。仅图谱使用的全量题目
查询在 `view === "graph"` 时才启用，避免题库首屏重复请求。

生产 build 的具体 chunk 大小会随功能变动。当前仍会看到 Vite 大 chunk 警告，主要来自 lazy-loaded Monaco editor API、Shiki 语言包和部分训练图谱资源；判断首屏体验时应结合懒加载边界、预取时机和压缩后传输体积，而不是只看单个 chunk 的警告。

## 代码导航

- React App：[frontend/src/main.tsx:5976](../../frontend/src/main.tsx#L5976)
- lazy component 声明：[frontend/src/main.tsx:146](../../frontend/src/main.tsx#L146)
- 工作台预取：[frontend/src/main.tsx:180](../../frontend/src/main.tsx#L180)
- 题库页：[frontend/src/main.tsx:619](../../frontend/src/main.tsx#L619)
- 工作台：[frontend/src/main.tsx:1558](../../frontend/src/main.tsx#L1558)
- 提交动作：[frontend/src/main.tsx:1867](../../frontend/src/main.tsx#L1867)
- 状态连接：[frontend/src/main.tsx:1914](../../frontend/src/main.tsx#L1914)
- 题解可视化入口：[frontend/src/main.tsx:2467](../../frontend/src/main.tsx#L2467)
- 独立可视化页：[frontend/src/main.tsx:2507](../../frontend/src/main.tsx#L2507)
- AlgorithmVisualizer：[frontend/src/components/AlgorithmVisualizer.tsx:381](../../frontend/src/components/AlgorithmVisualizer.tsx#L381)
- AI 面板：[frontend/src/components/AICopilotPanel.tsx:39](../../frontend/src/components/AICopilotPanel.tsx#L39)
- AdminPage：[frontend/src/main.tsx:3841](../../frontend/src/main.tsx#L3841)
- Agent session timeline：[frontend/src/main.tsx:3449](../../frontend/src/main.tsx#L3449)
- API client：[frontend/src/lib/api.ts:524](../../frontend/src/lib/api.ts#L524)
- Agent SSE client：[frontend/src/lib/api.ts:842](../../frontend/src/lib/api.ts#L842)
- WebSocket 创建：[frontend/src/lib/api.ts:907](../../frontend/src/lib/api.ts#L907)
- starter 生成：[frontend/src/lib/problemModes.ts:977](../../frontend/src/lib/problemModes.ts#L977)
- locale registry：[frontend/src/lib/i18n.ts:5](../../frontend/src/lib/i18n.ts#L5)
- locale fallback helpers：[frontend/src/lib/i18n.ts:53](../../frontend/src/lib/i18n.ts#L53)

## 讲解口径

讲前端时不要只说 “React”。更好的说法是：

The frontend is organized around the learner workflow. The workbench owns the active problem, language, judge mode, code draft, run cases, submission state, WebSocket events, polling fallback, and AI panel state. Static learning material lives in the statement/detail dock, while personalized AI help lives in the copilot panel. TanStack Query handles server data like problems, solutions, profiles, and submission history, while local UI preferences such as theme, panel sizes, collapsible header state, drafts, and locale are stored locally or synced to the user profile.

## 本章检查点

- 一个按钮点击如何定位到 API client 方法？
- 哪些数据适合 TanStack Query，哪些只是本地 UI 状态？
- 为什么 WebSocket 已经存在，仍然需要 polling fallback？
- 哪些重组件不应进入首屏同步 bundle？
- 扩展第三种语言时，为什么应修改 locale registry 而不是散落的二分判断？

准备动手时继续读 [07. 第一次贡献](07-first-contribution.md)；遇到启动、构建或线上加载问题，
转到 [06. 运行、测试、部署与排障](06-ops-and-testing.md)。
