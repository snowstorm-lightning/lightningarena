# 00. 第一天上手：先跑通，再读代码

这是一篇为第一次接触 LightningArena 的开发者准备的动手导览。目标不是一次理解所有实现，而是在
30–60 分钟内建立正确的第一印象：项目有哪些运行组件、用户如何完成一次判题、代码入口
在哪里，以及环境出问题时先看什么。

## 本章目标

完成本章后，你应该已经：

- 打开过题库和工作台。
- 分别执行过一次 Run 和 Submit。
- 确认过 API health 和 Compose 服务状态。
- 找到过一个前端请求入口和一个后端路由。
- 知道下一章该读什么，而不是继续盲目浏览文件树。

本章不要求你理解 Redis pending reclaim、Docker sandbox 参数、数据库所有表或 Agent
评估算法。

## 开始前自检

本地完整体验需要：

- Docker Engine，或启用了 Linux containers 的 Docker Desktop。
- Git。
- Python 3.11+ 和 `uv`，用于宿主机侧 lint 与后端测试。
- Node.js `20.19+` 或 `22.12+`、npm `10+`，用于前端开发和测试。

目标域名尚待切换。已有数据时，启动前先阅读[迁移指南](../MIGRATION.md)。
WSL 用户应把仓库放在 Linux 文件系统，例如 `~/projects`，避免 `/mnt/c` 的
文件语义和 I/O 性能问题。

## 第一步：认识顶层目录

先了解以下入口：

```text
lightningarena/        Python 包、arena 命令行和质量评测数据集
backend/              FastAPI、业务服务、Worker、沙箱和数据模型
frontend/             React/TypeScript 页面与 API client
tests/                后端测试
docs/project-guide/   当前教学路线
docker-compose.yml    本地运行拓扑
```

不要从 `backend/` 的每个文件开始逐个阅读。后面会从真实请求反向定位所需代码。

## 第二步：启动完整运行环境

在仓库根目录执行：

```bash
test -f .env || cp .env.example .env
docker compose ps
docker compose up -d postgres redis api worker agent-worker
docker compose exec api uv run alembic -c backend/alembic.ini upgrade head
docker compose ps
```

常规启动会复用已有镜像和容器，不需要 `--build`。只有镜像缺失、Dockerfile 发生变化或
明确需要重建时才构建；如果你刚加入团队，先确认现有环境，而不是直接下载或重建全部依赖。

如果题库为空，导入内置数据：

```bash
docker compose exec api uv run python -m backend.scripts.seed_data
```

打开 [http://127.0.0.1:8010](http://127.0.0.1:8010)。

### 到这里怎样算成功

```bash
curl http://127.0.0.1:8010/api/v1/health
```

应得到包含 `"status":"healthy"` 的 JSON。`docker compose ps` 中至少应看到
`postgres`、`redis`、`api` 和 `worker` 处于 running 或 healthy。

如果失败，不要继续猜代码。直接跳到
[06. 运行、测试、部署与排障](06-ops-and-testing.md#常见排障)，按现象检查日志和组件。

## 第三步：完成一次用户闭环

在页面中按顺序操作：

1. 打开题库，选择一道带公开样例的题。
2. 进入工作台，先保留 starter code。
3. 点击 **Run**，观察公开输入、期望输出和实际输出。
4. 修改或完成代码，再点击 **Submit**。
5. 观察状态从 `pending` / `judging` 到最终 verdict。

完成一次提交后，直接打开仓库内的
[交互式系统导览](interactive/index.html)。
先选择“判题步进”，逐个点击刚才实际看到的状态；这比一开始背所有类名更容易建立联系。

如果需要通过本地服务器打开导览，请保持当前目录在仓库根目录并运行：

```bash
uv run python -m http.server 8765 --bind 127.0.0.1
```

然后访问
[http://127.0.0.1:8765/docs/project-guide/interactive/](http://127.0.0.1:8765/docs/project-guide/interactive/)；
详细说明和端口冲突处理见 [interactive/README.md](interactive/README.md)。

重点观察，而不是急着理解实现：

| 你看到的动作 | 现在只需知道 |
| --- | --- |
| 打开题目 | 前端通过 API 读取题目和公开信息。 |
| Run | 只处理公开样例或自定义公开输入。 |
| Submit | 进入正式判题，隐藏用例不显示内容。 |
| pending | API 已创建提交，任务可能在等待 Worker。 |
| judging | Worker 正在调用 Docker 沙箱。 |
| 最终结果 | 数据已写回，页面通过 WebSocket 或轮询获得终态。 |

如果还没有正确答案，也没关系。新人学习的第一个目标是看见状态流，而不是刷题通过率。

## 第四步：第一次从页面走到代码

现在只追“题目列表”这个简单请求：

1. 浏览器打开开发者工具的 Network 面板。
2. 刷新题库页，找到 `/api/v1/problems` 请求。
3. 前端请求封装位于
   [frontend/src/lib/api.ts](../../frontend/src/lib/api.ts)。
4. 后端路由位于
   [backend/api/problems/__init__.py](../../backend/api/problems/__init__.py)。
5. FastAPI 路由的统一注册位于
   [backend/main.py](../../backend/main.py)。

你不需要马上看懂所有 schema。先建立一个基本习惯：

```text
页面动作 → Network 请求 → frontend API client → backend route → service/model
```

下一章会把 PostgreSQL、Redis、Worker 和 Docker 加到这张图里。

## 第五步：认识开发反馈循环

后端改动通常从最小相关测试开始：

```bash
uv run pytest tests/test_submission_service.py -q
uv run ruff check .
```

前端改动通常从相关测试开始：

```bash
cd frontend
npm test
npm run build
```

较大改动交付前的完整命令见
[06. 运行、测试、部署与排障](06-ops-and-testing.md#测试矩阵)。第一次阅读时只要知道：
测试应和改动一起定位，不要等功能全部写完才第一次找测试。

## 常见的新人误区

- **一开始就读完整个 `main.tsx`。** 先按页面和函数入口跳读。
- **把 Run 当成小号 Submit。** 两者的用例范围和安全语义不同。
- **在宿主机直接启动 API、PostgreSQL 或 Worker。** 本项目默认 runtime 由 Compose 管理。
- **看到提交慢就只查前端。** `pending`、`judging`、无终态分别对应不同排查方向。
- **配置 AI 后才能使用 OJ。** AI 默认可以关闭，题库和判题不依赖模型服务。
- **为了修问题查看或打印隐藏用例。** 隐藏用例边界不能为调试让路。

## 本章检查点

在继续之前，确认你能回答：

1. LightningArena 本地页面和 health API 的地址是什么？
2. Run 和 Submit 最明显的产品区别是什么？
3. 哪四个 Compose 服务构成最小运行闭环？
4. 一个页面请求如何从 Network 面板定位到后端路由？
5. 环境坏了时应该去哪一章，而不是继续读业务代码？

如果有三项以上还说不清，重新走一遍“第三步”和“第四步”即可。

## 下一站

继续读 [01. 项目整体架构](01-architecture.md)。阅读时只关注组件职责和箭头方向；
Redis 恢复策略、Agent Worker 和前端所有页面都可以留到后面。
