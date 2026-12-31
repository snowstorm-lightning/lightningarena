# LightningArena 开发交接

更新于 2026-12-31 · [进度和历史验证](CODEX_PROGRESS.md) · [总览](architecture/overview.md) · [术语](architecture/terminology.md)

## 从哪里继续

**阶段 1 已完成，下一步是[阶段 2](roadmap/v0.1.md)工作空间和独立评测。**
独立判题已可用，交互式 SDK 和新 CLI 仍是目标设计。基线版本号 `0.1.0` 不表示这些功能已经可用。
见[阶段 0 实测](CODEX_PROGRESS.md)和[固定样例](../lightningarena/datasets/examples/)。

| 引用 | 作用 |
| --- | --- |
| `fastoj-final` · `f707c20` | 原 FastOJ 最后版本 |
| `lightningarena-before-refactor` · `055c5cb` | 完成改名的代码和历史文档，保留在 `master` 基线 |
| `refactor/v0.1` | 分阶段开发、测试、提交和推送的分支 |

Git 标签不包含本地配置、数据卷或忽略文件。在 WSL 工作目录中保护原有个人资料。
完整[旧交接记录](https://github.com/snowstorm-lightning/lightningarena/blob/lightningarena-before-refactor/docs/CODEX_HANDOFF.md)
也可用 `git show lightningarena-before-refactor:docs/CODEX_HANDOFF.md` 阅读。

## 开发启动清单

1. 读 [AGENTS.md](../AGENTS.md)、[决策记录](decisions/README.md)和[路线图](roadmap/v0.1.md)。先检查 `git status -sb`、当前分支和标签。保留他人改动。
2. 在使用已有环境前按[迁移指南](MIGRATION.md)检查 Docker Desktop、实际卷挂载、备份及端口。上次本地迁移保留了旧卷，新环境使用独立卷。不要假定现场仍与记录一致。不要启动第二个实例写入同一卷，也不要以重跑种子的方式检查数据。
3. 核对[当前验收手册](ACCEPTANCE_HARNESS.md)的结果，建立旧行为测试及性能基线。将只读数据盘点与隔离样例分开，保留差异，不覆盖历史题库。记录程序执行、候选判定和平台故障的区别。
4. 在独立测试材料中固定 Two Sum 双接口和一个小型 Python 统计库修复。先证明原始仓库能复现问题、部分修复仍有回归、参考修复能通过。可信验收材料单独管理。
5. 阶段 0 有证据后，按[共享判题与 SDK 计划](architecture/core-design.md)继续。每阶段更新进度、确认工作区与改动范围，按逻辑提交。发布生产与手动触发部署需单独授权。

## 源码入口

| 需要核对的行为 | 入口 |
| --- | --- |
| 安装方式与原 CLI | [pyproject.toml](../pyproject.toml)、[cli.py](../lightningarena/cli.py)、[CLI 测试](../tests/test_cli.py) |
| 用户提交、模式和统计 | [提交服务](../backend/services/submission_service.py)、[用例视图](../backend/services/problem_service.py)、[提交回归](../tests/test_submission_service.py) |
| 执行、比较与隔离 | [判题任务](../backend/worker/tasks/judge_task.py)、[沙箱](../backend/sandbox/executor.py)、[结果过滤测试](../tests/test_judge_task_security.py)、[监督测试](../tests/test_judge_worker.py) |
| 旧题库与函数包装 | [题库测试](../tests/test_seed_catalog.py)、[函数模式测试](../tests/test_function_mode.py) |
| 已有出题业务 | [出题 Worker](../backend/worker/agent_worker.py)、[后台用例](../backend/api/admin_agent.py#L672)、[出题服务](../backend/services/problem_authoring_agent.py) |

## 容易误读的地方

- [现有出题 Agent](project-guide/09-multi-agent-and-evaluation.md)具备自己的队列、草稿和审批流程。`arena benchmark` 衡量出题质量门禁。解题 Agent 的 Episode 和实验报告应独立计量。
- 核心 SDK 不反向导入平台。`model_clients/` 是目标模型客户端目录。当前 `.gitignore` 会忽略名为 `models/` 的新目录。规划中的本地运行制品也需在首次生成前确认存放位置和忽略规则。
- `finish` 是提交请求，候选冻结后才独立评测。遇到模型或基础设施错误、预算耗尽且未提交时，不能凭空给出候选失败或真实模型成功结论。
- 保留 [双语说明](../README.zh-CN.md)、现有[系统导览](project-guide/README.md)和[部署手册](DEPLOYMENT.md)的可用性。完整中文源码学习文档在实现稳定后交付。
