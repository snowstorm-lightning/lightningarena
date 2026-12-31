# LightningArena 开发进度

更新于 2026-12-31 · [当前交接](CODEX_HANDOFF.md) · [设计总览](architecture/overview.md) · [实施路线](roadmap/v0.1.md)

## 当前检查点

**架构整理已完成。V0.1 开发尚未开始。** 本次交付限 Markdown 文档。
`refactor/v0.1` 从 `lightningarena-before-refactor`（`055c5cb`）分出，`master` 保留重命名后的可用版本。

| 阶段 | 状态 | 交付物或验收目标 |
| --- | --- | --- |
| 设计 | 已完成 | [六篇架构文档](architecture/overview.md)、[六份决策记录](decisions/README.md)、[验收矩阵](roadmap/v0.1.md) |
| 0 基线 | 待开始 | 核对数据与测试基准，固定算法和仓库样例 |
| 1 共享判题 | 待开始 | SDK 独立安装，Docker 判题与旧 OJ 行为一致 |
| 2 环境 | 待开始 | 受控工具、文件状态、候选冻结、独立验收 |
| 3 Agent | 待开始 | 统一循环、三种策略、模型与错误恢复 |
| 4 实验 | 待开始 | 有限并发、制品、轨迹与重放 |
| 5 交付 | 待开始 | SDK、CLI 与旧产品回归，基于最终源码的中文学习文档 |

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
