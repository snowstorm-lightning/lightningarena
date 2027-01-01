# LightningArena 文档导航

[中文 README](../README.zh-CN.md) · [English README](../README.md) · [开发交接](CODEX_HANDOFF.md) · [当前进度](CODEX_PROGRESS.md)

**当前可运行 OJ、沙箱判题、AI 辅助和多智能体出题，以及独立 SDK、CLI 和 Coding Agent。** 先读[中文源码学习指南](architecture/learning.md)。基线为 `lightningarena-before-refactor`。

## 按目的阅读

| 我想做什么 | 从这里开始 |
| --- | --- |
| 运行已有产品、追踪一次提交 | [第一天上手](project-guide/00-first-day.md) → [现有系统地图](project-guide/01-architecture.md) → [判题链路](project-guide/02-judge-pipeline.md) |
| 了解重构原因和范围 | [目标架构](architecture/overview.md) → [架构决策与参考](decisions/README.md) |
| 理解一次 Agent 如何修复代码 | [术语](architecture/terminology.md) → [Coding Agent](architecture/coding-agent.md) → [环境与容器](architecture/environment.md) |
| 了解独立调用、并发和重放 | [SDK 核心设计](architecture/core-design.md) → [数据、评测与轨迹](architecture/data-and-evaluation.md) |
| 了解下一阶段已确认、待实现的设计 | [三项目协作与验收](architecture/lightning-integration.md) → [编程数据与溯源](architecture/programming-data.md) → [会话与推理](architecture/session-and-inference.md) |
| 核对开发基线 | [工程约定](../AGENTS.md) → [交接](CODEX_HANDOFF.md) → [V0.1 分阶段路线及验收](roadmap/v0.1.md) |
| 升级已有环境 | [迁移与回滚](MIGRATION.md) → [现有产品验收](ACCEPTANCE_HARNESS.md)。生产部署另见[运维指南](DEPLOYMENT.md) |

## 现有实现与历史资料

- [项目导览](project-guide/README.md)和[交互式导览](project-guide/interactive/index.html)描述现有代码。出题 Agent 负责草稿和质量审核，解题 Coding Agent 在独立 SDK 中运行。
- [原需求与实现计划](../specs/README.md)和[早期依赖审计](dependency-audit.md)保留为历史资料。当前依赖以 [Python 配置](../pyproject.toml)、[uv 锁文件](../uv.lock)和[前端锁文件](../frontend/package-lock.json)为准。
- 在 [重构前基线](https://github.com/snowstorm-lightning/lightningarena/tree/lightningarena-before-refactor/docs) 可查阅完整旧进度和交接记录。`fastoj-final` 保存原品牌最后版本。标签仅保存已提交的文件，数据库、卷、本地配置与忽略文件需另行保护。
- 实测结果、模拟条件和限制见[开发进度](CODEX_PROGRESS.md)。
