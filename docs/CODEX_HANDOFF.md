# LightningArena 开发交接

更新于 2027-01-01 · [进度和历史验证](CODEX_PROGRESS.md) · [总览](architecture/overview.md) · [术语](architecture/terminology.md)

## 从哪里继续

**V0.2 已完成 Arena 侧的独立验收。** 从[验收路线和源码地图](roadmap/v0.2.md)与[实测记录](CODEX_PROGRESS.md)开始。V0.1 的任务、工具、执行与隔离见[中文源码学习指南](architecture/learning.md)。本分支尚未合并或部署。保留本地数据卷、私有资料和评测种子。

**下一步在 LightningMind 工作区完成训练消费端。** [可直接转交的说明、样例和任务提示](../contracts/README.md)不依赖 Arena 内部模块。先对接[离线 SFT 1.0](guide-mind.md)，再完成[同条件评测](guide-comparison.md)和[外部采样](guide-session.md)。保留自研模型路线，首轮优先选择开源模型。真实训练仍需确定获准使用的数据版本、基础模型、模板、保留集和预算。Lab 未接入前由人编排。

在 Arena 侧用 `uv run python contracts/preflight.py` 重跑模拟联调。只交付经过审核的 `sft/` 导出副本。来源缓存、私有数据集、评测材料和整个运行目录均不外发。协议演进参考[三项目协作](architecture/lightning-integration.md)、[编程数据与溯源](architecture/programming-data.md)、[会话与推理](architecture/session-and-inference.md)和[决策 007–010](decisions/README.md)。

| 引用 | 作用 |
| --- | --- |
| `fastoj-final` · `f707c20` | 原 FastOJ 最后版本 |
| `lightningarena-before-refactor` · `055c5cb` | 完成改名的代码和历史文档，保留在 `master` 基线 |
| `refactor/v0.1` | SDK、CLI 和共享判题，三项目边界讨论归档于 `442f095` |
| `refactor/v0.2` | 数据、采样、对照评测和独立协议验收 |

Git 标签不包含本地配置、数据卷或忽略文件。在 WSL 工作目录中保护原有个人资料。
完整[旧交接记录](https://github.com/snowstorm-lightning/lightningarena/blob/lightningarena-before-refactor/docs/CODEX_HANDOFF.md)
也可用 `git show lightningarena-before-refactor:docs/CODEX_HANDOFF.md` 阅读。

## 开发启动清单

1. 读 [AGENTS.md](../AGENTS.md)、[决策记录](decisions/README.md)和[路线图](roadmap/v0.2.md)。先检查 `git status -sb`、当前分支和标签。保留他人改动。
2. 在使用已有环境前按[迁移指南](MIGRATION.md)检查 Docker Desktop、实际卷挂载、备份及端口。上次本地迁移保留了旧卷，新环境使用独立卷。不要假定现场仍与记录一致。不要启动第二个实例写入同一卷，也不要以重跑种子的方式检查数据。
3. 无需启动平台即可用 `uv run arena tasks list` 检查 SDK。先确认判题镜像，再跑 `uv run arena run stats --agent mock` 和 `ARENA_TEST_DOCKER=1 uv run --extra data pytest`。保留运行目录和独立私有材料。
4. 旧 OJ 回归参照[验收手册](ACCEPTANCE_HARNESS.md)，只在测试副本中执行写操作。管理员、草稿与 AI 链路的验证方式见[进度表](CODEX_PROGRESS.md)。
5. 如接入真实模型，先确认端点和数据外发范围。发布生产与手动触发部署需单独授权。

## 源码入口

| 需要核对的行为 | 入口 |
| --- | --- |
| 安装方式与原 CLI | [pyproject.toml](../pyproject.toml)、[cli.py](../lightningarena/cli.py)、[CLI 测试](../tests/test_cli.py) |
| 用户提交、模式和统计 | [提交服务](../backend/services/submission_service.py)、[用例视图](../backend/services/problem_service.py)、[提交回归](../tests/test_submission_service.py) |
| 执行、比较与隔离 | [判题任务](../backend/worker/tasks/judge_task.py)、[沙箱](../backend/sandbox/executor.py)、[结果过滤测试](../tests/test_judge_task_security.py)、[监督测试](../tests/test_judge_worker.py) |
| 旧题库与函数包装 | [题库测试](../tests/test_seed_catalog.py)、[函数模式测试](../tests/test_function_mode.py) |
| 已有出题业务 | [出题 Worker](../backend/worker/agent_worker.py)、[后台用例](../backend/services/authoring_jobs.py)、[出题服务](../backend/services/problem_authoring_agent.py) |

## 容易误读的地方

- [现有出题 Agent](project-guide/09-multi-agent-and-evaluation.md)具备自己的队列、草稿和审批流程。`arena benchmark` 衡量出题质量门禁。解题 Agent 的 Episode 和实验报告应独立计量。
- 核心 SDK 不反向导入平台。模型客户端位于 `model_clients/`，本地 `.arena/` 已从 Git 和镜像构建上下文排除。
- `finish` 是提交请求，候选冻结后才独立评测。遇到模型或基础设施错误、预算耗尽且未提交时，不能凭空给出候选失败或真实模型成功结论。
- 保留 [双语说明](../README.zh-CN.md)、现有[系统导览](project-guide/README.md)和[部署手册](DEPLOYMENT.md)的可用性。新调用链见[学习文档](architecture/learning.md)。
