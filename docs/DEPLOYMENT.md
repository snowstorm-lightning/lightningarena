# LightningArena CI/CD 部署流程

已有环境请先阅读[改名迁移指南](MIGRATION.md)。新目录、镜像和数据库名只适用于新建环境或已验证的迁移目标。请勿覆盖旧 `.env`。

目标：本机和服务器尽量使用同一套 Docker Compose 拓扑。GitHub Actions
负责 build 镜像，服务器只负责 pull 镜像和重启容器。

## 环境文件

运行时只使用 `.env` 这个文件名。

- 本机：在仓库根目录把 `.env.example` 复制成 `.env`。
- 服务器：把 `.env.prod.example` 复制到 `/opt/projects/lightningarena/.env`，再填真实生产值。
- 不要提交真实 `.env`；仓库已经忽略 `.env` 和 `.env.*`，但保留安全模板 `.env.example` 和 `.env.prod.example`。
- 常规“本机 + 一台服务器”流程不需要 `.env.dev`。只有你需要在同一台机器上频繁切换多套本地环境时，才考虑额外的 `.env.dev`。

## 本机运行

```bash
test -f .env || cp .env.example .env
docker compose ps
docker compose config --quiet
docker compose up -d postgres redis api worker agent-worker
```

打开：

```text
http://127.0.0.1:8010
```

导入题库并创建第一个管理员：

```bash
docker compose exec api uv run python -m backend.scripts.seed_data
docker compose exec api uv run arena create-admin --username admin --email admin@example.com
```

后续数据库迁移在 API 容器内执行：

```bash
docker compose exec api uv run alembic -c backend/alembic.ini upgrade head
```

前端本地开发：

```bash
cd frontend
npm ci
npm run dev
```

## GitHub Actions

仓库现在有两个 workflow：

- `.github/workflows/ci.yml`：包含代码或配置变更的 PR 和 `master` 推送时运行后端 lint/test、前端 build/test；纯文档变更（`*.md`、`docs/**`、`specs/**`）会被忽略。
- 手动运行 `.github/workflows/deploy.yml` 会构建并发布 `lightningarena-api` 和 `lightningarena-worker` 镜像。两种 Worker 共用后者。`lightningarena-judge` 使用稳定标签，镜像缺失、推送包含运行时变更或手动勾选 `build_judge` 时才构建。随后工作流会通过 SSH 上传 Compose 文件、拉取镜像并重启服务。
- 默认情况下，推送到 `master` 会跳过发布流程。迁移验收通过后才可将仓库变量 `ARENA_AUTO_DEPLOY` 设为 `true`，让代码或配置变更触发自动发布。纯文档变更仍会跳过。

需要在 GitHub 仓库 Settings -> Secrets and variables -> Actions 里配置：

```text
DEPLOY_HOST              # 服务器公网 IP 或域名
DEPLOY_SSH_PRIVATE_KEY   # 可以以 ubuntu 用户登录服务器的私钥
REGISTRY_USERNAME        # 镜像仓库登录用户名
REGISTRY_PASSWORD        # 镜像仓库登录密码或访问凭据
```

可选 secrets：

```text
DEPLOY_PORT              # SSH 端口，默认 22
```

可选 repository variable：

```text
ARENA_DEPLOY_PATH        # 默认 /opt/projects/lightningarena
ARENA_AUTO_DEPLOY        # 默认关闭，迁移验收后可设为 true
CONTAINER_REGISTRY       # 默认 ccr.ccs.tencentyun.com
REGISTRY_NAMESPACE       # 镜像仓库命名空间；默认使用小写 GitHub owner
ARENA_JUDGE_IMAGE_TAG    # 默认 py311-node24-torch271
```

镜像仓库命名空间建议显式配置。默认值只适合 GitHub owner
刚好等于镜像仓库 namespace 的情况。`ARENA_JUDGE_IMAGE_TAG` 是稳定运行时 tag，只有
Python/Node/JDK/Go/NumPy/PyTorch 等判题运行环境变化时才需要调整或在手动运行
workflow 时勾选 `build_judge`。

## 服务器准备

SSH 到服务器：

```bash
ssh ubuntu@YOUR_SERVER_IP
```

安装 Docker Engine 和 Docker Compose plugin，然后创建部署目录：

```bash
sudo mkdir -p /opt/projects/lightningarena
sudo chown ubuntu:ubuntu /opt/projects/lightningarena
cd /opt/projects/lightningarena
```

在服务器上创建 `/opt/projects/lightningarena/.env`，可以参考 `.env.prod.example`。至少要改：

```text
ARENA_IMAGE_REGISTRY=ccr.ccs.tencentyun.com
ARENA_IMAGE_OWNER=你的镜像仓库命名空间，必须小写
ARENA_IMAGE_TAG=latest
ARENA_JUDGE_IMAGE_TAG=py311-node24-torch271
ARENA_POSTGRES_DB=lightningarena
ARENA_POSTGRES_USER=lightningarena
ARENA_POSTGRES_PASSWORD=足够长的随机数据库密码
ARENA_SECRET_KEY=足够长的随机应用密钥
ARENA_CORS_ORIGINS=["https://arena.snowstormlightning.top"]
ARENA_JUDGE_INLINE_FALLBACK=false
ARENA_AI_AGENT_ASYNC=true
ARENA_AI_AGENT_TASK_MAX_RETRIES=3
ARENA_AI_AGENT_PENDING_IDLE_MS=30000
ARENA_AI_AGENT_WORKER_HEARTBEAT_TTL_SECONDS=15
```

生产环境应保持 `ARENA_DEBUG=false` 和 `ARENA_JUDGE_INLINE_FALLBACK=false`。Redis 或
Judge Worker 不可用时提交接口会返回 `503 Judge service unavailable`，而不是在
API 容器内执行用户提交。

Worker 默认开启 parent/child 判题监督：

```text
ARENA_JUDGE_CHILD_PROCESS_ENABLED=true
ARENA_JUDGE_TASK_HARD_TIMEOUT_SECONDS=120
ARENA_JUDGE_CHILD_TERMINATE_GRACE_SECONDS=3
ARENA_JUDGE_ACTIVE_TASK_TTL_SECONDS=180
```

`ARENA_JUDGE_TASK_HARD_TIMEOUT_SECONDS` 是整次 submission 的 parent 级兜底时间，不是
单个 testcase 的 time limit。题目用例很多或单题时间限制较高时，应在生产 `.env`
中调大这个值，并让 `ARENA_JUDGE_ACTIVE_TASK_TTL_SECONDS` 大于 hard timeout 或至少覆盖
最长的无进度阶段。Worker 服务在 Compose 中使用 `restart: unless-stopped`，
healthcheck 只验证应用配置可 import 且 Redis 可 ping，不会执行判题。

多智能体出题由独立 `agent-worker` 执行。它复用 worker 业务镜像，但启动命令是
`python -m backend.worker.agent_worker`，并需要和 API 相同的 AI profile 配置、
Docker socket 和 judge runtime。生产应保持 `ARENA_AI_AGENT_ASYNC=true`；否则长模型调用
会回到 API BackgroundTask，失去 Redis pending reclaim 和死信恢复。
API 和 `agent-worker` 的 Stream、consumer group、pending idle、heartbeat key/TTL
必须保持一致；Compose 已把 `.env` 中的 `ARENA_AI_AGENT_*` 队列设置同时传给两个服务。

在服务器生成随机密钥：

```bash
openssl rand -hex 32
```

确认服务器目录、卷、密钥和镜像命名空间后，在 GitHub Actions 页面手动运行
`Build and Deploy`。勾选 `build_judge` 会强制重建判题镜像，工作流仍会执行完整部署。

仅在全新空库首次部署完成后初始化应用数据：

```bash
cd /opt/projects/lightningarena
docker compose exec api uv run python -m backend.scripts.seed_data
docker compose exec api uv run arena create-admin --username admin --email admin@example.com
```

## 网络和 HTTPS

推荐生产结构：

- `.env` 里保持 `ARENA_BIND=127.0.0.1`、`ARENA_PORT=8010`。
- 在服务器上用 Nginx 或 Caddy 做 HTTPS 反向代理。
- 服务器防火墙或安全组只开放 `80`、`443` 和 SSH 端口。

API 镜像内置生产前端，并在应用层完成两项基础优化：

- 大于 1 KiB 的可压缩响应使用 gzip。
- Vite 带内容 hash 的 `/assets/*` 使用
  `Cache-Control: public, max-age=31536000, immutable`；`/` 和 `/app`
  使用 `Cache-Control: no-cache`，确保新版本 HTML 不会继续引用旧 chunk。
- `docs/project-guide/interactive/index.html` 是仓库本地开发者文档，不由 API 镜像提供，
  不应配置为生产产品路由。

仓库提供了 Nginx HTTPS 示例
[`deploy/nginx/lightningarena.conf.example`](../deploy/nginx/lightningarena.conf.example)，其中也包含
gzip、静态资源缓存、WebSocket upgrade 和 HTTP 到 HTTPS 跳转。替换域名与证书路径
后可执行：

```bash
sudo cp deploy/nginx/lightningarena.conf.example /etc/nginx/conf.d/lightningarena.conf
sudo nginx -t
sudo systemctl reload nginx
```

不要给 HTML 设置一年缓存；Vite 的 JS/CSS 文件名带 hash，可以长期 immutable，
但入口 HTML 必须在每次访问时重新验证。部署后可检查：

```bash
curl -I --compressed https://arena.snowstormlightning.top/
curl -I --compressed https://arena.snowstormlightning.top/assets/实际的-index-hash.js
```

第一条应看到 `Cache-Control: no-cache`，第二条应看到一年 immutable 缓存；
压缩资源请求应带 `Content-Encoding: gzip`，响应还应有 `Vary: Accept-Encoding`。

Caddy 示例：

```text
arena.snowstormlightning.top {
  reverse_proxy 127.0.0.1:8010
}
```

如果暂时不用反向代理，把 `ARENA_BIND=0.0.0.0`，保留 `ARENA_PORT=8010`，并在
服务器防火墙或安全组开放 `8010`。这适合临时验证，不建议作为正式公网部署。

## 日常运维

查看状态：

```bash
cd /opt/projects/lightningarena
docker compose ps
docker compose logs --tail=100 api worker agent-worker
```

如果提交长时间停在 judging，可以检查 worker 的 active task marker：

```bash
docker compose exec redis sh -lc 'for key in $(redis-cli --scan --pattern "judge:worker:active-task:*"); do echo "$key"; redis-cli GET "$key"; done'
```

marker 的 JSON 里有 `submission_id`、`message_id`、`last_progress_at` 和
`deadline_at`。如果 worker parent 终止或 kill 了 judge child，child 内部的 Docker
executor `finally` 可能来不及清理容器；生产排障时也要检查是否有残留
`lightningarena-judge-*` 容器。如果 worker parent 崩溃，heartbeat 会过期，pending message
会由其他 worker 的 reclaim 流程接管。

手动按当前 `.env` 镜像标签重启：

```bash
cd /opt/projects/lightningarena
docker compose pull api worker agent-worker
docker compose up -d --remove-orphans api worker agent-worker
```

只有判题运行时发生变化时，才需要拉取并重启 `judge-runtime`：

```bash
cd /opt/projects/lightningarena
docker compose pull judge-runtime
docker compose up -d judge-runtime api worker agent-worker
```

备份 PostgreSQL：

```bash
cd /opt/projects/lightningarena
umask 077
backup=$(mktemp lightningarena-XXXXXX.dump)
docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$backup" &&
  docker compose exec -T postgres pg_restore -l < "$backup" > /dev/null
```
