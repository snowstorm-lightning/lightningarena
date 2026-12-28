# 从 FastOJ 迁移到 LightningArena

本次改名保留 Git 历史和 `fastoj-final` 标签。数据库表结构、Alembic 版本链、Redis
Stream 名称和消费者组保持不变。**仓库改名不会迁移数据卷、修改数据库或发布服务。**
以下是维护窗口内的操作方案。备份和恢复演练通过之前，请勿启动新版 API 或 Worker。

## 先识别数据

旧目录 `~/projects/fastoj`、旧的 `COMPOSE_PROJECT_NAME` 和命令行 `-p` 都可能影响卷名。
新安装默认使用 `lightningarena_postgres_data` 和 `lightningarena_redis_data`。
如果原项目名是 `fastoj`，旧卷通常叫 `fastoj_postgres_data` 和 `fastoj_redis_data`。
**以实际挂载为准**。空库可能意味着接入了新卷，先停服务查卷，不要执行 seed。

在原部署主机核实 Docker 上下文、项目、端口和挂载。下面的 `docker compose` 指原版本
Compose 文件和原环境文件，必要时显式指定 `-p`、`-f` 和 `--env-file`。不要用新模板
猜测旧服务的配置，也不要将解析后的完整配置、备份或容器环境输出到日志。

```bash
docker context show
docker compose ls -a
docker compose ps -a
docker volume ls
docker compose ps -aq postgres redis | xargs -r docker inspect \
  --format '{{.Name}} {{range .Mounts}}{{.Type}} {{.Name}} {{.Destination}} {{end}}'
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT current_database(), current_user"'
docker compose exec -T redis redis-cli INFO persistence
```

记录 PostgreSQL 和 Redis 的镜像版本、卷名、数据库和角色、用户数、题目数、提交数、
Alembic 版本、队列长度和待处理数。另存原 Compose、私有 `.env`、运行镜像标签和代理配置。
用 `docker ps -a --filter label=fastoj.judge=true` 核对旧沙箱，等在途任务结束。
新版只按 `lightningarena.judge`、提交 ID 和消息 ID 清理自己的任务。

## 一致性备份

先暂停接收请求并排空判题、出题队列，确认没有活跃任务，再停旧 API、Worker 和其他写入端。
旧版没有 `agent-worker` 时从命令中去掉该服务。以下 Bash 示例在原项目执行，用受限目录
保存数据库归档和 Redis 冷备份。确认每步成功并在隔离环境试恢复，归档目录检查本身不足以验证恢复。

```bash
set -e
umask 077
backup=$(mktemp -d "$HOME/arena-backup.XXXXXXXX")
docker compose stop api worker agent-worker
docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$backup/database.dump"
docker compose exec -T postgres pg_restore -l < "$backup/database.dump" > /dev/null
docker compose exec -T redis redis-cli SAVE
docker compose stop redis
mkdir "$backup/redis"
docker compose cp -a redis:/data/. "$backup/redis/"
docker compose stop postgres
```

核对 Redis 的 `SAVE` 返回 `OK`，备份应包含实际启用的 RDB 或 AOF 文件及其清单。
保留原持久化模式。对自定义角色、授权、扩展及表空间另做备份。备份留在受控位置，
禁止提交到仓库。不要使用 `down -v`、卷清理命令或让两个实例同时写同一卷。

## 准备新版配置

在新目录单独准备 `.env`。本地参考 [开发模板](../.env.example)，生产参考
[生产模板](../.env.prod.example)。保留原密钥、队列参数和实际端口，避免覆盖原文件。

| 原设置 | 新设置和注意事项 |
| --- | --- |
| `FASTOJ_BIND`、`FASTOJ_PORT`、`FASTOJ_DEBUG` | `ARENA_BIND`、`ARENA_PORT`、`ARENA_DEBUG` |
| `FASTOJ_IMAGE_*`、`FASTOJ_JUDGE_IMAGE_TAG` | `ARENA_IMAGE_*`、`ARENA_JUDGE_IMAGE_TAG`。镜像前缀为 `lightningarena-` |
| `POSTGRES_*`、`REDIS_*` | `ARENA_POSTGRES_*`、`ARENA_REDIS_*`。Compose 会为 PostgreSQL 官方镜像提供原生键 |
| `DATABASE_URL`、`SECRET_KEY`、`CORS_ORIGINS`、`AI_*`、`JUDGE_*` | 加上 `ARENA_` 前缀。Compose 内数据库地址由数据库用户名、密码和库名生成 |
| `FASTOJ_ADMIN_PASSWORD` | `ARENA_ADMIN_PASSWORD`。非交互运行时显式传给容器中的 `arena create-admin` |
| `VITE_API_BASE_URL` | `ARENA_PUBLIC_API_BASE_URL`。仅用于单独部署前端时的公开 API 地址，禁止放入密钥 |
| `DEPLOY_PATH` 仓库变量 | `ARENA_DEPLOY_PATH`，默认 `/opt/projects/lightningarena` |

应用读取进程环境和 `.env`，进程环境优先，同一来源优先使用 `ARENA_`。开发 Compose
对已有无前缀配置保留过渡读取，生产模板须使用新键。旧的不安全执行开关不会继承。
开发及生产 Compose 都强制 `ARENA_JUDGE_USE_DOCKER=true` 和
`ARENA_ALLOW_UNSAFE_LOCAL_EXECUTION=false`。不要修改已有角色密码来匹配模板。

## 选择数据路径

### 推荐方式　恢复到独立新卷

新目录使用 `COMPOSE_PROJECT_NAME=lightningarena` 和 `ARENA_POSTGRES_DB=lightningarena`。
确认目标卷名未占用，原服务已停止，数据库和 Redis 版本、持久化模式与源端相符。
下例适用于项目默认的单一数据库所有者。若有额外角色或授权，先安排对应恢复方案。
新版命令使用目标环境的 Compose 文件。服务器上的部署文件名为 `docker-compose.yml`，
仓库内检查生产模板则需显式指定 `-f docker-compose.prod.yml`。

```bash
docker compose config --quiet
docker compose up -d --wait postgres
docker compose exec -T postgres sh -c 'pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$backup/database.dump"
docker compose create redis
docker compose cp -a "$backup/redis/." redis:/data/
docker compose up -d --wait redis
```

### 过渡方式　显式复用原卷

需要暂时保留旧库名时，在新版 `.env` 中指定下列配置。示例仅适用于实际核对结果与下列名称一致的环境。
保留原数据库密码，并同步调整需要使用的 `ARENA_DATABASE_URL`。外部卷必须已存在，名称错误时应停止。

```dotenv
COMPOSE_PROJECT_NAME=lightningarena
ARENA_EXTERNAL_VOLUMES=true
ARENA_POSTGRES_VOLUME=fastoj_postgres_data
ARENA_REDIS_VOLUME=fastoj_redis_data
ARENA_POSTGRES_DB=fastoj
ARENA_POSTGRES_USER=fastoj
```

确认旧容器已停止后，执行 `docker compose config --quiet` 和
`docker compose up -d --wait postgres redis`。已有数据目录中的库和角色不会因修改初始化变量而改名。
后续可用独立新卷方案完成数据库改名。共享原卷时，新服务的写入也会改变回滚所用的数据。

## 验收、切换与回滚

1. 对比目标卷挂载、库名、角色、各表行数、Alembic 版本、队列和消费者组。查到空库、版本异常或任务数不符时立即停止。API 启动会执行迁移，不要提前启动。
2. 核对新镜像、运行目录、CORS 和反向代理。仅在获准的环境中执行 `docker compose up -d api worker agent-worker`，检查 `docker compose ps`、`/api/v1/health` 返回的 `LightningArena`、旧账号登录、历史提交、公开样例、两种模式的 Run/Submit 和 WebSocket 进度。确认 Docker 不可用时拒绝执行。
3. 同源访问时前端将 `fastoj.*` 迁移到 `lightningarena.*`，已有新数据优先。切换到 `arena.snowstormlightning.top` 会改变浏览器来源。切换前请用户另存本地草稿，切换后重新登录。不要复制令牌。历史题目来源、用户内容和审计记录保留原文。
4. 验收通过后单独安排 TLS、DNS 和流量切换。手动触发部署会改动服务器。仓库变量 `ARENA_AUTO_DEPLOY` 保持未设置，直到允许自动部署。详见[部署流程](DEPLOYMENT.md)。
5. 验收失败时保持停写，停止新版服务。独立卷方案使用旧配置、原镜像和原卷恢复。复用卷方案先确认版本和数据兼容，必要时将备份恢复到隔离卷后再切回。若新版已经接收写入，先保全增量并完成对账，避免直接回退丢失新数据。
