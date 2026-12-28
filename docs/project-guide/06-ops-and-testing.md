# 06. 运行、测试、部署与排障

这篇文档回答“我怎么把项目跑起来、怎么验证它没坏、线上怎么部署、常见问题怎么定位”。详细命令以根目录 [README.zh-CN.md](../../README.zh-CN.md) 和 [docs/DEPLOYMENT.md](../DEPLOYMENT.md) 为准，这里强调理解和排障思路。

## 怎么使用本章

这不是要求新人一次背完的顺序课程，而是一份按场景查阅的操作手册：

- 第一次启动：读“本地运行方式”和“第一次启动后的最小验收”。
- 准备提交改动：读“测试矩阵”和“测试覆盖怎么理解”。
- 修改数据模型：读“数据库迁移”。
- 线上发布：先读“部署流程”，再打开完整部署文档。
- 出现故障：直接按现象进入“常见排障”，不要从头通读。

建议先完成 [00. 第一天上手](00-first-day.md)。涉及生产操作时，以
[docs/DEPLOYMENT.md](../DEPLOYMENT.md) 为最终命令来源。

## 本地运行方式

升级旧环境前先按[迁移指南](../MIGRATION.md)核对数据卷和连接配置。

本地运行默认使用 Docker Compose。PostgreSQL、Redis、API、Worker 和 judge runtime
都由 Compose 管理；常规启动、UI 复查、数据库迁移和排障都不要在宿主机直接启动
API/Worker，也不要依赖宿主机 PostgreSQL/Redis。

```bash
test -f .env || cp .env.example .env
docker compose ps
docker compose up -d postgres redis api worker agent-worker
docker compose exec api uv run alembic -c backend/alembic.ini upgrade head
```

服务拓扑来自 [docker-compose.yml:1](../../docker-compose.yml#L1)。API 默认通过 Compose 设置 `ARENA_JUDGE_ASYNC=true`，并连接 Compose 内的 PostgreSQL 和 Redis，看 [docker-compose.yml:49](../../docker-compose.yml#L49)。常规启动、UI 复查和排障优先复用已有容器和镜像；只有首次环境缺镜像、Dockerfile 变更或明确需要重建时，才使用 `docker compose up --build`。

如果只做后端代码开发，宿主机侧仍然可以运行 lint/test，但 runtime 继续使用 Docker
容器：

```bash
uv sync --extra dev
uv run ruff check .
uv run pytest
```

前端本地开发：

```bash
cd frontend
npm run dev
```

首次 clone 或 `node_modules` 缺失时才需要先安装前端依赖。

## 第一次启动后的最小验收

服务启动后先做最小闭环，不必一开始跑完整矩阵：

1. `docker compose ps` 确认 `postgres`、`redis`、`api`、`worker` 是 running 或 healthy。
2. 访问 API health：`GET /api/v1/health`，确认 API 进程可用。
3. 打开前端，进入题库页，确认题目列表能加载。
4. 选择一题，在工作台点 Run，确认公开用例结果能返回。
5. 再点 Submit，确认状态会从 pending/judging 进入 finished，且隐藏用例不展示输入、期望输出或实际输出。

如果第 4 步失败，优先看 API 和 Docker judge；如果第 5 步一直 pending，优先看 Worker heartbeat 和 Redis；如果最终结果能出现但页面没有实时进度，优先看 WebSocket relay 和 polling fallback。

## 配置来源

配置类在 [backend/core/config.py:5](../../backend/core/config.py#L5)。它从 `.env` 读取：

- `ARENA_DATABASE_URL`
- `ARENA_REDIS_URL`
- JWT secret 和过期时间
- Judge Docker 配置
- Redis Stream 配置
- Worker child-process watchdog 配置：`ARENA_JUDGE_CHILD_PROCESS_ENABLED`、`ARENA_JUDGE_TASK_HARD_TIMEOUT_SECONDS`、`ARENA_JUDGE_CHILD_TERMINATE_GRACE_SECONDS`、`ARENA_JUDGE_ACTIVE_TASK_TTL_SECONDS`
- AI provider 配置

不要把真实 `.env`、API key、JWT 或生产数据库密码写进文档、日志或截图。

## 数据库迁移

Alembic 配置在 `backend/alembic.ini` 和 `backend/alembic/`。本地开发常用：

```bash
docker compose exec api uv run alembic -c backend/alembic.ini upgrade head
```

这条命令从 API 容器内连接 Compose 网络里的 PostgreSQL，避免宿主机 `.env` 或
`localhost:5433` 凭据与容器 runtime 不一致。已有数据库如果没有 `alembic_version`，
项目提供了 `backend/scripts/migrate_or_stamp.py` 做安全 stamp。

导入题目 Agent 增加了 `problem_drafts.source_metadata_json`，迁移是 `20260606_0008_problem_draft_source_metadata.py`。如果本地已有数据库想立即试导入功能，需要先执行上面的 `alembic upgrade head` 并重启 API。

讨论区树状回复/点赞/RBAC 权限和双模式样例视图分别增加了 `20260607_0009_discussion_tree_likes_rbac.py`
与 `20260607_0010_testcase_io_metadata.py`。导入题目 Agent 的运行时服务不维护特定题目的修复脚本；
需要修正历史题目时，应通过后台草稿编辑、重新校验和批准流程处理。

## 测试矩阵

按照仓库约定，较大变更交付前要跑：

```bash
uv run ruff check .
uv run pytest
(cd frontend && npm run build)
(cd frontend && npm test)
```

如果改了 Docker、Worker、WebSocket/SSE、沙箱或真实提交流程，还要跑：

```bash
docker compose ps
docker compose up -d api worker
docker compose ps
```

如果这类改动确实改变了镜像内容，再把第二条改为 `docker compose up --build -d api worker`。

验收手册在 [docs/ACCEPTANCE_HARNESS.md](../ACCEPTANCE_HARNESS.md)。

## 测试覆盖怎么理解

后端 tests 重点覆盖：

- 队列语义：`tests/test_queue_streams.py`
- 提交服务生产拒绝、开发 fallback 和权限：`tests/test_submission_service.py`
- Worker 消费任务：`tests/test_judge_consumer.py`
- Worker parent/child watchdog：`tests/test_judge_worker.py`
- Docker 沙箱：`tests/test_sandbox_executor.py`
- Function mode 包装：`tests/test_function_mode.py`
- Seed catalog 官方题解和增强用例：`tests/test_seed_catalog.py`
- Public solution API language fallback：`tests/test_solution_api.py`
- AI hidden-test safety：`tests/test_ai_service.py`
- Problem authoring/import：`tests/test_problem_authoring_agent.py`
- WebSocket 鉴权：`tests/test_websocket_auth.py`

前端 tests 重点覆盖：

- API 错误格式化。
- schemas。
- i18n：locale registry、`lang` 映射、本地化搜索和 fallback helper。
- problemModes。
- AI panel 和 run result panel。
- TrainingGraph。
- Admin 导入题目表单和导入 API payload。

## 部署流程

生产部署文档在 [docs/DEPLOYMENT.md](../DEPLOYMENT.md)。当前思路：

1. GitHub Actions 跑 CI。
2. 手动触发部署或在迁移完成后设置 `ARENA_AUTO_DEPLOY=true`，构建 API、Worker 和所需的 Judge 镜像。
3. 推送到配置的镜像仓库，默认使用腾讯云容器镜像服务。
4. SSH 到 Tencent Cloud 服务器。
5. 上传生产 Compose 文件。
6. pull 镜像并重启容器。
7. 用 Nginx 或 Caddy 做 HTTPS 反向代理。

生产环境仍使用 `.env` 作为运行时配置文件，但真实 `.env` 不提交。

## 常见排障

### 提交一直 pending

优先检查：

- `docker compose ps` 看 worker 是否 running。
- Redis 是否 healthy。
- Worker 是否能连接 Docker socket。
- Worker heartbeat 是否存在。相关代码在 [backend/services/queue_service.py:44](../../backend/services/queue_service.py#L44)。
- Worker active task marker 是否长期不变。可以用 `docker compose exec redis sh -lc 'for key in $(redis-cli --scan --pattern "judge:worker:active-task:*"); do echo "$key"; redis-cli GET "$key"; done'` 查看，里面有 `submission_id`、`message_id`、`last_progress_at` 和 `deadline_at`。
- 生产环境如果没有 heartbeat 会返回 `503 Judge service unavailable`；只有 `ARENA_DEBUG=true` 或 `ARENA_JUDGE_INLINE_FALLBACK=true` 才允许 inline fallback。相关代码在 [backend/services/submission_service.py:265](../../backend/services/submission_service.py#L265) 和 [backend/services/submission_service.py:225](../../backend/services/submission_service.py#L225)。

### 提交一直 judging

优先区分是 child 卡住还是 parent/worker 崩了：

- Child 卡住：parent 仍有 heartbeat，active task marker 会显示当前 submission。超过 `ARENA_JUDGE_TASK_HARD_TIMEOUT_SECONDS` 后 parent 会 terminate/kill child，按 submission/message 标签清理残留 Docker judge 容器，并把任务 retry 或 dead-letter。
- Parent 崩溃：heartbeat 会消失，原 stream message 留在 pending；其他 worker 的 `claim_pending` 会在 owner heartbeat 失效后接管。
- Compose 层：worker 服务配置了 `restart: unless-stopped`；进程崩溃会由 Docker 重启。healthcheck 只验证配置可 import 且 Redis 可 ping，不执行判题，也不会替代业务层 watchdog。
- 残留容器：正常 Docker executor 路径会在 `finally` 里删除容器；如果 parent hard-kill child，child 可能来不及执行 `finally`。当前 parent 会清理当前 task 标签匹配的 `lightningarena-judge-*` 容器，生产上仍建议监控残留容器数量。

### WebSocket 没有实时进度

先看最终结果是否能通过轮询出现。如果最终结果正常，说明判题链路没坏，问题可能在 WebSocket 或 Redis pub/sub relay。

检查：

- API startup 是否创建 relay task：[backend/main.py:119](../../backend/main.py#L119)
- relay 是否订阅状态 channel：[backend/api/websocket/status_relay.py:13](../../backend/api/websocket/status_relay.py#L13)
- 前端是否调用 `makeJudgeSocket`：[frontend/src/lib/api.ts:907](../../frontend/src/lib/api.ts#L907)

### Docker judge 不可用

检查：

- `judge-runtime` 镜像是否构建成功。
- API/Worker 容器是否挂载 `/var/run/docker.sock`。
- `ARENA_JUDGE_CONTAINER_IMAGE` 是否等于当前 judge image。
- `ARENA_ALLOW_UNSAFE_LOCAL_EXECUTION` 是否保持关闭。生产不要依赖 host subprocess。

Docker 执行入口在 [backend/sandbox/executor.py:92](../../backend/sandbox/executor.py#L92)。

### AI 模型不可用

核心 OJ 不依赖 AI。AI profile 不可用时，普通用户模型列表会过滤不可用 profile，AI 调用返回正常 503，不影响题库和判题。

检查：

- `/api/v1/ai/profiles`
- AI provider 配置是否存在。
- 本地 Qwen 服务是否监听在容器可访问的地址。

### Agent run 长时间停在 running

Compose/生产默认用独立 `agent-worker` 消费 `agent:tasks` Redis Stream。先检查：

```bash
docker compose ps api agent-worker redis
docker compose logs --tail=200 agent-worker
docker compose exec redis redis-cli XPENDING agent:tasks agent-workers
docker compose exec redis redis-cli XLEN agent:dead-letter
```

Worker 会用 `XAUTOCLAIM` 恢复超过 `ARENA_AI_AGENT_PENDING_IDLE_MS` 的 pending 消息，
并在多次异常后写入 `agent:dead-letter`。模型返回的普通 schema/质量失败会正常结束
run，不会作为队列崩溃无限重试。API 写 Redis 失败时会回退到本进程 BackgroundTask，
但生产仍应修复 Redis/agent-worker，而不是长期依赖回退。

质量诊断：

```bash
uv run arena benchmark
docker compose exec api uv run arena report --limit 500
```

管理端的质量概览来自
`GET /api/v1/admin/agent/evaluations/metrics`，不是前端自行统计。

### 前端 build 很大

当前首屏主入口已经做过组件级 code splitting：Monaco editor、Shiki 代码高亮、React Flow 图谱、xterm 判题时间线、AI 面板、运行结果、认证/设置页都会按需加载。`cd frontend && npm run build` 时如果仍看到 Vite 大 chunk 警告，先看具体 chunk 名：

- `index-*.js`：主入口。如果明显变大，说明可能又有重依赖被同步 import。
- `editor.api2-*.js`：Monaco editor lazy chunk，只有工作台编辑器加载时需要。
- `cpp-*.js`：Shiki C++ grammar lazy chunk，只有题解代码块按 C++ 高亮时需要。

不要直接调高 `chunkSizeWarningLimit` 来掩盖新的主入口膨胀；只有确认超限 chunk 都是已懒加载资产时，警告才是可接受的。

### 线上第一次打开工作台慢

先在浏览器 Network 面板区分三种等待：

1. `index-*.js` 或 CSS 慢：检查首屏 bundle、gzip 和服务器到用户的网络距离。
2. `editor.api2-*.js` 慢：这是 Monaco lazy chunk；确认题目入口的
   pointer/focus/idle preload 已触发，并检查连接是否处于省流或 2G 模式。
3. `/api/v1/problems/*` 慢：这是数据接口，不是 chunk 下载；检查 API、数据库查询和
   反向代理耗时。

生产 API 自身会 gzip 大响应，并给 `/assets/*` 返回一年 immutable 缓存；HTML
入口返回 `no-cache`。Nginx 示例在
[`deploy/nginx/lightningarena.conf.example`](../../deploy/nginx/lightningarena.conf.example)。
可以用 `curl -I --compressed` 检查 `Content-Encoding`、`Vary` 和
`Cache-Control`。如果资源文件名带 hash，却每次都返回 `no-cache`，浏览器会重复
验证；如果 HTML 被设置为 immutable，新部署又可能继续引用已经不存在的旧 chunk。

## 代码导航

- 配置类：[backend/core/config.py:5](../../backend/core/config.py#L5)
- Compose 拓扑：[docker-compose.yml:1](../../docker-compose.yml#L1)
- API health：[backend/main.py:106](../../backend/main.py#L106)
- API startup tasks：[backend/main.py:112](../../backend/main.py#L112)
- 静态压缩与缓存策略：[backend/main.py:42](../../backend/main.py#L42)
- Nginx 生产示例：[deploy/nginx/lightningarena.conf.example](../../deploy/nginx/lightningarena.conf.example)
- Queue heartbeat：[backend/services/queue_service.py:44](../../backend/services/queue_service.py#L44)
- Agent queue：[backend/services/agent_queue_service.py](../../backend/services/agent_queue_service.py)
- Agent worker：[backend/worker/agent_worker.py](../../backend/worker/agent_worker.py)
- Inline fallback：[backend/services/submission_service.py:225](../../backend/services/submission_service.py#L225)
- Docker sandbox：[backend/sandbox/executor.py:92](../../backend/sandbox/executor.py#L92)
- Seed 官方题解：[backend/scripts/seed_official_solutions.py](../../backend/scripts/seed_official_solutions.py)
- Seed 用例增强：[backend/scripts/seed_testcase_augmentation.py](../../backend/scripts/seed_testcase_augmentation.py)
- 部署文档：[docs/DEPLOYMENT.md](../DEPLOYMENT.md)
- 验收手册：[docs/ACCEPTANCE_HARNESS.md](../ACCEPTANCE_HARNESS.md)

## 讲解口径

运维和测试可以这样讲：

Verification is split into unit-level backend tests, frontend component/schema tests, build checks, and Docker-level smoke tests. The most critical path is the real judge workflow, because it crosses API, Redis, Worker, Docker, database writes, WebSocket events, and frontend rendering. The project also documents a manual acceptance harness for browser scenarios and hidden-test safety checks.

## 本章检查点

- 常规启动为什么不应默认使用 `--build`？
- 数据库迁移为什么从 API 容器内执行？
- `pending`、`judging` 和“只有实时进度缺失”各自先查什么？
- 什么情况下只跑局部测试，什么情况下必须跑完整矩阵？
- 首屏慢时，如何区分 HTML 缓存、入口 bundle、lazy chunk 和 API 延迟？

第一次准备提交代码时，把本章和 [07. 第一次贡献](07-first-contribution.md) 配合使用。
