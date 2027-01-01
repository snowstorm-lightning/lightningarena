# 编程数据、来源关系与离线训练协议

[三项目协作](lightning-integration.md) · [交互与推理](session-and-inference.md) · [V0.1 任务、评测与轨迹](data-and-evaluation.md)

**V0.2 已实现 Arena 侧的导入、发布、来源关系和 SFT 1.0 导出。** [独立读取器](../../contracts/read_sft.py) 可在没有 Arena 和 Mind 的环境中核对 JSONL 交付物。真实分词、训练及跨项目联调仍未完成。详见 [V0.2 验收范围](../roadmap/v0.2.md)。

## 从一条互联网记录到多个可用对象

假设下载了一道包含两份解答的 Python 题目。其中一份接受函数参数，另一份从标准输入读取数据。即使暂时缺少测试，题目和解答仍有研究价值。V0.2 用两条同组的 [Python 样本](../../lightningarena/data/records.py) 表示它们。仓库 Issue 与补丁通过[专用导入流程](../guide-repository.md)审核。编程问答、代码解释和外部 Agent 轨迹属于长期范围。通用预训练文本与大规模原始代码语料交给 Mind。

| 对象 | 在示例中保留什么 |
| --- | --- |
| `RawRecord` 原始记录 | 来源、版本、许可、原始标识与记录摘要。需要回到原始内容时另行保存原文件或固定上游版本 |
| `Example` 编程样本 | 每条记录对应一个接口，包含题面、可选解答、公开样例、验收材料、来源组与授权 |
| `Task` 可执行任务 | `example.task()` 提取 `function` 或 `stdio` 公开视图，`Task.samples` 仅含公开测试。取得独立评测器还要检查授权与验收条件 |
| `Episode` 与 `Trajectory` | 一次尝试及其有序事件。导入的外部对话保留原始身份，不能充当 Arena 实测记录 |
| `Candidate` 与 `Evaluation` | 冻结代码或补丁，以及针对该候选、任务版本和评测器版本作出的独立判定 |
| `Dataset` 数据集 | 一次发布所固定的成员版本、来源分组、用途、划分和授权 |

一份函数解答通过验收，只证明这一组合通过了指定版本的检查。另一份解答仍需单独验证。更换评测器后可以复用候选，追加新的评测记录。

## 从导入到发布

[Source](../guide-sources.md) 读取本地或固定版本的远程文件。平台另有[只读 OJ 种子适配器](../guide-oj.md)。`arena data import` 创建独立导入目录，`arena data publish` 从一份或多份导入生成不可覆盖的版本。默认保存在 `~/data/lightningarena`，可由 `ARENA_DATA_HOME` 或 `--root` 调整。详见[发布逻辑](../../lightningarena/data/dataset.py)。

每版包含 `manifest.json`、`examples.jsonl`、`relations.jsonl`。**这些文件属于可信数据目录，可能包含验收材料。** 交给训练端时只分发经过审核的 SFT 导出副本。

## 发布前分开检查三件事

1. **是否允许使用。** 分别审核评测、训练、导出和外发权限。导入授权与记录自身限制取交集。SFT 导出要求 `train` 划分且同时具备 `train`、`export` 权限。发送给外部推理端还需 `external_model`。权限不明的资料和历史用户提交默认排除。隐藏测试、私有参考材料及验收明细只留在可信评测侧。
2. **是否存在跨集合重复。** 导入后查重，为同题翻译、不同接口、改写、修复和派生轨迹分配同一来源组 `group_id`。同一版内，来源组、ID 或规范化后的相同题面跨划分会被拒绝。不同发布版本和语义近似的改写仍需额外核对。
3. **有哪些质量证据。** `publish --verify` 才会在 Docker 中独立验证具备条件的参考解。通过记 `verified`，候选未通过记 `failed`。`partial` 仅说明有公开样例但独立验收条件不足，不能据此推断公开测试已运行。其余区分 `unverified` 和 `unverifiable`。基础设施故障会中止发布。`validate --verify` 可复核但不改写版本。

## 每种关系只有一个权威来源

跨项目协议约定使用同一种对象引用 `ObjectRef`。用项目、对象类型、ID 和版本定位发布对象，用摘要核对内容。本地路径和临时云端地址只负责取回内容。

| 关系 | 谁维护 | 如何查询 |
| --- | --- | --- |
| 评测针对哪个候选 | Arena 业务对象的强类型字段，例如 `Evaluation.candidate_digest` | 统一关系表可从字段生成只读索引 |
| 数据由什么派生 | 生产派生物的项目发布 `derived_from` | 沿关系回到原始记录 |
| 实验计划使用什么 | Lab 发布 `planned_input` | 对照实验配置 |
| 训练实际使用什么 | Mind 发布 `used_dataset` | 对照实际数据集版本。若需确定某条记录是否参与更新，还要查采样和过滤记录 |
| 实验检验哪个假设 | Lab 发布 `tests_hypothesis` | 将研究解释与评测事实分开查询 |

跨项目关系采用统一的 `Relation` 结构，记录稳定 ID、关系类型、起点与终点引用、发布方。假如 Lab 计划使用 v3，Mind 最终使用 v4，两条关系均需保留。各项目独立发布自己的记录，重复导入同一关系不增加副本，更正时保留原记录与修订关联。

Arena 的 [JSONL 关系索引](../guide-lineage.md)支持按发布方合并、查询及追踪更正历史。Lab 后续可据此汇总。强类型字段生成的关系不能在表中另行修改。以后需要图查询时，可以从相同来源构建图索引，三个项目无需共用数据库。

例如复核一个新模型时，先从检查点找到产生它的训练运行，沿 `used_dataset` 定位实际发布的清单。从清单成员追溯到候选和验证证据，再查产生该候选的任务、样本及原始来源。导出记录中的引用只用来定位这些事实，只有原维护方能更正它们。

## 一条训练记录只指定一个监督目标

[导出器](../../lightningarena/data/export.py) 写入[清单](../../contracts/manifest.v1.schema.json)和 JSONL 或 Parquet 分片。逐条语义以[训练记录 Schema 1.0](../../contracts/training-record.v1.schema.json)为准。可对照[合成记录](../../contracts/examples/sft-v1/train-00000.jsonl)及[配套清单](../../contracts/examples/sft-v1/manifest.json)试读。该样例未经独立验收，`verification` 为 `unverified`、`verdict` 为 `null`，默认严格读取会拒绝它。

- `context` 只含模型可见的有序文本消息，`target` 是唯一监督目标。`evidence` 和 `provenance` 只用于校验与溯源。SDK 的多模态制品引用不在 SFT 1.0 文本协议内。
- `solution` 使用和单轮推理相同的 [code_messages](../../lightningarena/agents.py#L205)，目标为完整 Python 源码。默认仅接受独立验证通过的参考解或明确指定的合格运行。使用 `--allow-unverified` 可纳入尚无通过证据的参考解，已判失败的解答仍排除。
- `repair` 与 `tool_call` 需要指定已通过验收的运行和经人工审阅的模型动作步骤，并显式允许未验证目标。修复还要求先有失败反馈再有编辑。上下文取自相应模型请求，目标从解析后的动作重构，标为未验证。最终 AC 不能证明每一步都正确，也不能还原模型原始回复。

## 两个仓库如何验收同一批数据

1. Arena 负责单一发布版本内的划分检查、导出授权和证据关联。消费方应另查清单来源及授权，摘要只能验证一致性。
2. [独立读取器和接入指南](../guide-mind.md)说明如何检查版本、字段、分片摘要、重复 ID 与监督区间。当前消费器严格校验字段，修改协议前双方应先对照同版样例做兼容测试。
3. Mind 接入后，用实际模板与分词器确认仅监督目标，统计截断、丢弃和无监督 Token 的记录。真实训练效果通过[固定保留集对照](../guide-comparison.md)复核。
