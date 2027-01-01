# 在不同项目间追溯数据来源

[编程数据设计](architecture/programming-data.md) · [关系协议实现](../lightningarena/data/lineage.py) · [测试](../tests/test_lineage.py)

判断一次训练用了哪些数据，先查 Mind 记录的训练运行。Lab 的实验计划可以用来对照。两条记录可能指向不同版本，需要分别保留。要进一步确认单条样本实际参与了参数更新，还需要 Mind 的采样与过滤记录。

## 文件协议 1.0

关系快照为 UTF-8 JSONL，每行一条 `Relation`。三方各自发布事实，使用方在独立位置合并索引。不要将可变索引写回已发布的数据集。

| 字段 | 含义 |
| --- | --- |
| `schema_version` | 固定字符串 `1.0`，独立于数据集版本 |
| `source` 和 `target` | 各为一个对象引用。由字符串 `project`、`kind`、`id`、`version` 确定对象版本，可附 `digest`，使用 SHA-256 小写十六进制，允许 `sha256:` 前缀 |
| `producer` | 发布项目，须与 `source.project` 一致。可取 `arena`、`mind`、`lab` |
| `type` | 关系类型，按下表区分维护方 |
| `supersedes` | 更正时引用前一条关系 ID。首次发布时省略 |
| `id` | 对去掉 `id` 的对象使用 [canonical](../lightningarena/core.py) 编码 UTF-8 后计算 SHA-256，取小写十六进制。按键排序，保留 Unicode 字符，不添加额外空白或换行 |

| 可发布项目 | 关系及示例 |
| --- | --- |
| 来源对象的维护方 | `derived_from` 标识派生来源，`generated_by` 标识生成过程 |
| Mind | `used_dataset` 从 `training_run` 指向 `dataset`，`initialized_from` 标识初始化来源 |
| Lab | `planned_input`、`tests_hypothesis`、`compared_with`、`supports`、`contradicts` 记录实验意图、对照与解释 |

核心关系由强类型字段维护。评测对应哪个候选，以及任务尝试对应哪个任务，均不接受通过关系文件修改。关系引用只使用可披露的标识，发布前另行核对授权。内容摘要用来检查一致性，不能证明发布方身份。接收方只从可信渠道导入，按预期维护方分别合并。

## 生成并查询一份示例

在可写的临时目录内使用已安装的 SDK 运行以下示例。这里的 Mind 和 Lab 记录均为模拟数据。

```python
from pathlib import Path

from lightningarena.data.lineage import ObjectRef, Relation, merge_relations

plan = ObjectRef("lab", "experiment", "study", "1")
run = ObjectRef("mind", "training_run", "run-1", "1")
v1 = ObjectRef("arena", "dataset", "python", "1")
v2 = ObjectRef("arena", "dataset", "python", "2")
actual = Relation("used_dataset", run, v2, "mind")
merge_relations(Path("lab.jsonl"), [Relation("planned_input", plan, v1, "lab")])
merge_relations(Path("mind.jsonl"), [actual])
```

```bash
arena data relations merge index.jsonl lab.jsonl --producer lab
arena data relations merge index.jsonl mind.jsonl --producer mind
arena data relations query index.jsonl --target python
arena data relations query index.jsonl --type used_dataset --source run-1
```

重复合并相同记录时新增条数为零。查询按对象 ID 匹配，可跨版本返回多条记录，使用时继续核对项目、类型及版本。

若 Mind 确认此前登记的目标版本有误，可从原始记录生成更正。新训练运行应使用新的对象引用。

```python
fix = Relation("used_dataset", run, v1, "mind", supersedes=actual.id)
merge_relations(Path("mind.jsonl"), [fix], producer="mind")
```

再次合并 `mind.jsonl` 后，默认查询仅返回有效关系。`arena data relations query index.jsonl --history` 返回包含被更正记录的历史。更正必须保留原关系类型、来源对象和发布项目，变更目标版本或对象。若前序不存在、同一条记录被多次分叉更正、对象版本摘要冲突，整次合并失败，原文件保持不变。

本地索引按批读入内存，写入时使用同目录临时文件和独占锁，适合单机实验。并发写入遇到锁时应稍后重试。异常退出可能留下 `.文件名.lock`，确认写入方已结束后再处理。
