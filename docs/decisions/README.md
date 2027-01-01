# LightningArena 架构决策记录

[文档导航](../README.md) · [设计总览](../architecture/overview.md) · [V0.1 验收](../roadmap/v0.1.md) · [V0.2 验收](../roadmap/v0.2.md)

状态指设计选择，代码交付进度见[进度表](../CODEX_PROGRESS.md)。
实现期间如有新证据，保留原决定及背景，新增记录说明替代方案，并从旧记录链接到新记录。

## V0.2 · 三项目协作与数据基线

Arena 已实现[三项目协作](../architecture/lightning-integration.md)中的本地数据与会话接口，Mind 和 Lab 的真实联调仍待完成。

| 编号 | 需要回答的问题 | 决定 |
| --- | --- | --- |
| [007](007-project-boundaries.md) | 谁负责评测、奖励和研究决策？ | Arena 记录事实，Mind 计算训练奖励与损失，Lab 设计策略 |
| [008](008-data-and-lineage.md) | 如何交换编程样本并追溯来源？ | 分层对象、单一权威关系与模型无关的离线记录 |
| [009](009-agent-drivers.md) | 训练和评测如何共用 Agent？ | 双驱动会话、统一推理语义、按用途分层记录 |
| [010](010-data-baseline.md) | 如何复核数据版本与模型对照？ | 来源与缓存分离、固定发布版本，先用单轮 Python 源码建立基线 |

## V0.1 · 2026-12-31

| 编号 | 需要回答的问题 | 决定 |
| --- | --- | --- |
| [001](001-modular-monolith.md) | 如何让评测脱离平台独立运行？ | 单仓库、单 Python 项目、独立 SDK 与平台适配器 |
| [002](002-runtime-isolation.md) | 多轮开发和每次干净执行如何共存？ | 算法按次、仓库按 Episode、验收始终新建环境 |
| [003](003-task-format.md) | 如何管理题库、仓库和多模态文件？ | 版本化文件任务、按授权引用制品、独立私有定义 |
| [004](004-independent-evaluation.md) | 如何复核一次成功或失败？ | 冻结候选、可信独立判定、版本化奖励与三类重放 |
| [005](005-agent-loop.md) | 如何比较不同模型和工具策略？ | 可替换的 Agent，受控的交互循环，有限恢复 |
| [006](006-sdk-execution.md) | 如何兼顾个人调用和外部并行采样？ | 异步核心、同步入口、单机有限并发 |

架构记录关注为何这样选择，行为协议见[核心接口](../architecture/core-design.md)。

## 设计参考

- [OpenHands 工具协议](https://docs.openhands.dev/sdk/guides/custom-tools)帮助区分动作、观察与执行器。首版将执行权限留在环境侧。
- [Harbor 独立验证环境](https://docs.harborframework.com/tasks/separate-verifier)提供了分离求解与验收的参考。Arena 还要求从可信基线重建候选。
- [SWE-bench 数据集定义](https://www.swebench.com/SWE-bench/guides/datasets/)中的基准提交、修复目标和回归目标对应仓库验收的三个部分。
- [verl 的 Agent Loop](https://verl.readthedocs.io/en/v0.5.x/advance/agent_loop.html)展示了训练端对模型与工具 Token 的区分。首版只记录可获得的调用证据，训练数据加工交给 LightningMind。

这些项目作为设计参考，V0.1 没有计划把它们作为必装运行依赖。
