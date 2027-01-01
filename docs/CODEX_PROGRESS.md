# LightningArena 开发进度

更新于 2027-01-01 · [当前交接](CODEX_HANDOFF.md) · [设计总览](architecture/overview.md) · [实施路线](roadmap/v0.2.md)

## 当前检查点

**V0.2 已完成 Arena 侧的独立验证。** `refactor/v0.2` 从 `refactor/v0.1` 的 `442f095` 分出。代码和协议入口见[源码地图](roadmap/v0.2.md)、[数据管理](guide-data.md)和[Mind 重构交接](../contracts/README.md)。尚无真实训练、M0/M1 权重对照或 Lab 自动编排结果。

| 证据 | 2027-01-01 本地验证 |
| --- | --- |
| 自动检查 | 锁文件和 Ruff 通过。默认 pytest 552 项通过、34 项跳过。启用 Docker 和数据扩展后 586 项通过，4 条 FastAPI 弃用警告。出题质量门禁 6/6。前端构建通过，15 个文件共 81 项测试通过，保留前端数据更新和分块提示 |
| 安装与隔离 | 仓库外安装 0.2.0 最小 wheel，无 FastAPI、SQLAlchemy、Redis、PyArrow，CLI 可列任务并导入 108 条 OJ 函数记录。两个 Compose 示例配置校验通过。判题容器残留 0。默认平台保持停止，原 FastOJ 与 LightningArena 的 PostgreSQL 和 Redis 四个数据卷均保留 |
| 真实来源 | HF 和 ModelScope 的固定 MBPP full/train 分片分别以缓存、离线、流式读取，各 374 条，内容摘要一致。CLI 从三个读取路径各取前 6 条，合并发布 6 条，去重 12 条，5 条参考解通过，1 条不可自动验收。GitHub 固定提交读取 HumanEval。EvalPlus 的 HumanEvalPlus-Mini 仅试读 164 条 |
| 真实 Docker 参考解 | [版本和覆盖率](guide-algorithms.md)。OJ 函数 108/108、MBPP 297/374、HumanEval 102/164 可转换并通过，合计 507 份参考解、1,829 次检查。其余 139 条未按通过或失败计分。OJ 的 108 个 stdio 视图缺少原生参考程序。上述数据未用于模型训练 |
| 仓库与竞赛 | 小型离线 Python 仓库已在 Docker 对照基准、参考补丁与回归行为。GitHub PR 接口使用模拟 HTTP，未开展批量仓库抓取。CodeContests 转换使用合成记录。未做全量 CodeNet 导入 |
| 模拟联调 | [独立演练](../contracts/preflight.py)真实发布和导出，隔离的标准库读取器按严格策略接收 1 条。另一道保留题用预设回复测得 WA → AC。JSON 请求与回复由模拟采样器驱动，真实沙箱验收 AC。未调用真实模型、未更新权重 |

## V0.1 历史基线

**阶段 0–5 实现和本地验收已完成。** 见[源码学习指南](architecture/learning.md)和下方实测边界。
`refactor/v0.1` 从 `lightningarena-before-refactor`（`055c5cb`）分出，`master` 保留重命名后的可用版本。

| 阶段 | 状态 | 交付物或验收目标 |
| --- | --- | --- |
| V0.1 设计 | 已完成 | [架构文档](architecture/overview.md)、[决策 001–006](decisions/README.md)、[验收矩阵](roadmap/v0.1.md) |
| 0 基线 | 已完成 | 核对数据与测试基准，固定算法和仓库样例 |
| 1 共享判题 | 已完成 | SDK 独立安装，Docker 判题与旧 OJ 行为一致 |
| 2 环境 | 已完成 | 受控工具、文件状态、候选冻结、独立验收 |
| 3 Agent | 已完成 | 统一循环、三种策略、模型与错误恢复 |
| 4 实验 | 已完成 | 有限并发、制品、轨迹与重放 |
| 5 交付 | 已完成 | SDK、CLI 与旧产品回归，基于最终源码的中文学习文档 |

## 三项目协作设计 · 2027-01-01

- 已记录[项目边界和首轮验收](architecture/lightning-integration.md)、[数据表示、关系和离线训练协议](architecture/programming-data.md)、[双驱动会话与推理信息分层](architecture/session-and-inference.md)。背景和取舍见[决策 007–009](decisions/README.md)。
- `442f095` 仅记录讨论结果。后续的 Arena 侧实现及协议验收见上方 V0.2 检查点。
- 本次本地复核通过 Ruff、前端构建、15 个前端测试文件共 81 项测试。默认 pytest 通过 353 项、跳过 23 项，4 条弃用警告。本轮未启用 Docker 集成测试。下方为 V0.1 历史验收记录。

## 阶段 5 · 2026-12-31

| 证据 | 本次结果 |
| --- | --- |
| 实现提交 | 基线 `bd8d26f`、共享判题 `26f4866`、环境 `2dcc56a`、Agent `788bcb2`、实验 `ff3f208`、入口和平台 `b89d2e6` |
| 自动检查 | Ruff 通过。默认 pytest 353 项通过，23 项 Docker 测试按开关跳过。启用 `ARENA_TEST_DOCKER=1` 后 376 项全部通过，4 条警告。判题容器残留 0。出题质量门禁 6/6。前端构建成功，15 个测试文件共 81 项通过。保留弃用和前端分块提示 |
| 独立安装 | 用 uv 从 wheel 在仓库外安装最小依赖。SDK 与 CLI 同步、异步结果一致。真实 Docker 下跑通双接口 AC/WA、标准输入输出多轮模拟、统计库脚本、离线查看、动作重执行及独立重评。双并发单次模拟生成的 3 项尝试均通过，Token 实测值缺失 |
| 旧平台端到端 | 临时 Compose 项目用独立空库初始化 108 道内置题。注册、登录、历史查询，Maximum Subarray 的函数和 ACM 公开运行及正式提交均 AC，另测 WA、TLE。六次均收到 WebSocket 进度和结果。数据库 6 条运行记录，只有 2 条正式提交计入统计，均通过 |
| Docker 隔离 | 六次旧平台任务共检查 72 个判题容器，均验证禁网、无宿主挂载、只读根目录、用户、权限、CPU、内存、PID 和任务标签，全部回收。临时服务已关闭，数据卷均保留。未启动默认服务或修改生产部署 |
| 浏览器与权限 | 本机 Chromium 1280 × 900，验证中英文搜索、布局切换后重载、登录退出再登录、普通用户管理入口隐藏、Monaco 与模式切换、设置和管理员页面。普通用户访问管理与导入接口返回 403。管理员派发导入任务，真实出题 Worker 在禁用模型时以失败状态结束，返回值无原始材料 |
| CI 边界 | [GitHub CI](https://github.com/snowstorm-lightning/lightningarena/actions/runs/52906658509) 通过。常规 CI 校验 wheel、平台和前端。完整 Docker 构建与隔离回归另设手动工作流。生产部署仍独立，未触发 |
| 本机开销 | 与阶段 0 相同镜像及 10 个串行样例。容器 start 从 78–110 ms 变为 84–127 ms，执行段从 68–108 ms 变为 45–84 ms，总耗时从 392–457 ms 变为 349–430 ms。单批样本无法推断稳定加速，未实测内存峰值 |

### 证据边界

- 本机缺少构建 Dockerfile 所需的标准基础镜像。QA 使用本地已安装依赖的 Worker 镜像、当前源码与新构建的前端产物离线构建。两份 Compose 模板验证通过。未验证从零拉取依赖构建标准镜像，未在 GitHub 手动启动 Docker 或生产工作流。
- AI 安全过滤、草稿创建、修改、验证、审批和拒绝采用自动化测试与替身。未以真实模型完成出题、讲解或解题，未逐项执行完整浏览器人工清单。多模态仅验证引用、权限、完整性和模拟协议。性能与正确性结果不可外推到任意仓库或模型。
- 后续建议先验证指定真实文本模型与小规模盲测集，比较单次生成和多轮修复。准备发布时单独验证目标机器的镜像、资源配额、备份及回滚方案，另行授权生产和域名切换。

## 阶段 4 · 2026-12-31

- [实验](../lightningarena/experiments.py)按任务与种子配对，分别限制并发尝试、模型请求和容器数量。按 Episode ID 去重，保留总次数与有效判定两种分母。
- [轨迹](../lightningarena/trajectories.py)记录 SDK 源码、任务、候选与依赖镜像身份，复核事件顺序和文件摘要。原条件复核需要原私有材料。评测版本变化时另写结果。模型请求包含受限制品且无导出授权时仅导出事件索引。
- Ruff 通过。启用 Docker 的实验测试 7 项通过，残留 0。两个样例的离线事件、动作重执行与候选重评通过。另验制品损坏、私有标记、PNG/WAV/文件模拟授权、串行与双并发配对、取消互不影响。未运行真实多媒体模型。

## 阶段 3 · 2026-12-31

- [EpisodeRunner](../lightningarena/execution.py) 负责预算、取消与提交。[模型客户端](../lightningarena/model_clients/)区分暂时故障和无效响应，按实际请求计数。见[上下文决策](decisions/005-agent-loop.md)。
- Ruff 通过。启用真实 Docker 的 pytest 共 367 项通过，判题容器残留 0。固定脚本、多轮模拟模型和单次模拟生成各自通过 Two Sum 双接口与统计库修复，共九条路径。另测非法响应、重试、停滞、计划重置、上下文上限、预算耗尽和 Docker 故障归因。HTTP 兼容客户端只用模拟传输验证。没有配置本地模型服务，未调用外部付费服务。

## 阶段 2 · 2026-12-31

- [环境](../lightningarena/environments.py)使用受控内存文件树和精确上下文补丁。仓库每轮测试在同一专属容器中的新目录运行，程序生成的文件不会自动成为下一轮源码。冻结前回收容器，验收重新检查基线和候选摘要。仅支持有明确输入输出契约的示例，不支持自动评测任意仓库。
- [评测器](../lightningarena/evaluation/independent.py)从独立目录的本地随机种子生成额外检查，默认目录为 `.arena/private/`。保留该目录供原条件重评，禁止随公开记录分发。缺失时不能声称同条件复现。
- 启用 Docker 的 pytest 共 348 项通过，残留 0。人工固定动作验证 Two Sum 两个接口和仓库修复，覆盖基线、部分修复、完整修复、工作区测试改动、取消、活动进程回收、越界路径、链接和制品读权限。Ruff 通过，未调用模型。

## 阶段 1 · 2026-12-31

- 在干净 Python 3.12 环境安装 wheel 和锁定的最小依赖，确认不含 FastAPI、SQLAlchemy、Redis 和数据库驱动，SDK 判题未导入 backend。版本查询可用，管理命令缺少依赖时提示安装 platform。Dockerfile 选择平台依赖，服务镜像端到端验收留在阶段 5。
- [判题入口](../lightningarena/evaluation/algorithm.py) 接收 AlgorithmTask 与源码，函数和标准输入输出在独立 wheel 中分别验证 AC 与 WA。旧平台和出题比较共用实现。保留数据库和队列逻辑。禁用宿主执行，详见[运行决策](decisions/002-runtime-isolation.md)。
- Ruff 和 6 项出题质量检查通过。启用 `ARENA_TEST_DOCKER=1` 的 pytest 共 335 项通过，验证 Docker 资源、超时、输出上限、异常和清理，残留 0。七种语言的常量程序均通过，未逐题运行全部语言。未调用真实模型。

## 阶段 0 · 2026-12-31

- Git 基线为 `a579917`。Docker Desktop 上原 FastOJ 和 LightningArena 各自持有独立 PostgreSQL、Redis 卷，六个项目服务均已停止。复核原备份的双清单，给新卷做只读冷备份，连同本地配置保存在仓库外的私有目录。新备份通过 SHA-256 校验，并还原到禁网、无映射端口的独立 Compose 项目。核对后关闭临时容器，保留全部卷。
- 从副本只读比对。数据库 109 题，108 题与内置版本标识直接匹配，无需旧别名。标题、题面、模式、函数签名、输入输出格式、按序用例与视图元数据均无差异。仅数据库有的 1 题留在原库，未导出。未执行种子写入。
- 旧基线 Ruff、323 项 Python 测试、6 项出题门禁、前端构建及 81 项前端测试通过。新增测试后 328 项通过，3 项 Docker 测试按开关跳过。另跑 `ARENA_TEST_DOCKER=1 uv run pytest -qs tests/test_v01_baseline.py` 共 8 项通过。对照[判题与出题的比较逻辑](../tests/test_v01_baseline.py)及原有公开运行、自定义输入、正式提交、计分和重复消息测试。
- [公开任务](../lightningarena/datasets/examples/)均为版本 1。Two Sum 两种接口分别验证 WA 和 AC。统计库基线提交 `dc65687abc3eda454829d19b180a2153e2266ace` 属于独立样例仓库。用其源文件在旧沙箱中验证原始实现、部分修复、完整修复分别得到 RE/AC、AC/WA、AC/AC（空输入与原有行为）。预期值在候选进程外比较。此处只测固定程序，尚未调用模型或使用多轮环境。
- 本机实测镜像 ID 为 `sha256:925302b60a8e5a40e8832bb07ffd92f71ef912ea08fdda164f3b7b54e6918848`。一次计时批次串行创建 10 个容器，结束残留 0。Docker start 调用 78–110 ms，旧执行器计时 68–108 ms，含准备与清理总耗时每次 392–457 ms。旧内存字段为限额，峰值未知。此小样仅用于本机回归对照。

## 已有证据

| 日期与范围 | 验证结果 | 边界 |
| --- | --- | --- |
| 2026-12-31 文档阶段 | 在 `055c5cb` 的临时源码副本使用本地依赖运行 Ruff、pytest、`arena benchmark`、前端 build 与 test。323 项 Python 测试、6 项出题质量检查、81 项前端测试均通过，构建成功 | 保留 FastAPI 弃用、浏览器数据更新和大分块提示。未连接历史数据库，未启动 Docker 或调用真实模型 |
| 2026-12-28 本地迁移 | PostgreSQL 12 张表行数和内容校验值一致。Redis 历史流与消费进度核对通过。保留原卷及冷备份 | 仅代表迁移时的本地环境。108 道内置题与 109 道数据库题待按来源盘点 |
| 2026-12-28 现有产品端到端验证 | 独立副本中用临时账号完成浏览器登录和退出，函数与 ACM 的 Run、Submit 通过，WA、TLE、WebSocket 与 Docker 隔离及清理通过。迁移后本地 Worker 另验两种模式公开样例 | 真实 Docker 的 OJ 验收，不能替代新 Agent、仓库任务和真实模型实验 |
| 2026-12-28 命名迁移 | 保留旧 Python 导入、数据库结构、队列标识和兼容配置。GitHub CI 通过，部署任务跳过 | 生产、TLS 和 DNS 迁移仍需单独安排 |

## 历史记录

完整的[旧开发进度](https://github.com/snowstorm-lightning/lightningarena/blob/lightningarena-before-refactor/docs/CODEX_PROGRESS.md)
与[旧交接](https://github.com/snowstorm-lightning/lightningarena/blob/lightningarena-before-refactor/docs/CODEX_HANDOFF.md)
保存在基线标签。离线可运行 `git show lightningarena-before-refactor:docs/CODEX_PROGRESS.md`。
原 FastOJ 代码历史见 `fastoj-final`。
