# LightningMind 接入指南 · SFT 1.0

[项目分工](architecture/lightning-integration.md) · [数据来源](architecture/programming-data.md) · [溯源记录](guide-lineage.md) · [独立消费器](../contracts/read_sft.py) · [验收测试](../tests/test_mind_contract.py)

先用一个文件目录验证两端的数据约定。Arena 负责挑选获准训练的记录、验证候选并导出。Mind 负责模型模板、分词、目标掩码、组批和优化。此处只验证文件交换与监督区间，真实模型训练和两端在线联调仍需另行执行。

## 在独立环境试读

从仓库根目录运行。读 JSONL 只用 Python 标准库，无需启动 Docker 或导入 Arena。两个样例都是自有合成题。命令只读文件，输出协议版本、条数与验证策略，不执行解答。

```bash
uv run python -I -S contracts/read_sft.py contracts/examples/sft-v1-verified
uv run python -I -S contracts/read_sft.py contracts/examples/sft-v1 --allow-unverified
```

第一条从[经过 Docker 验收的快照](../contracts/examples/sft-v1-verified/manifest.json)读出一条记录，`verified_only=true`。第二条读取未验收样例，`verified_only=false`，去掉 `--allow-unverified` 应拒绝。首轮真实训练保持默认严格策略。

要从原始合成数据重新生成严格样例，在有判题镜像的 Arena 目录运行 `uv run python contracts/preflight.py`。该[演练](../contracts/preflight.py)还会在另一道保留题上比较两份预设回复，并用外部采样接口驱动一次独立判题。预期 `origin=mock`、`trained=false`、`external_verdict=ac`。每次生成新的独立检查输入，摘要会变。交给 Mind 时只取输出目录的 `sft/`，请勿复制整个工作目录。

Mind 可将 [read_sft.py](../contracts/read_sft.py)、[清单 Schema](../contracts/manifest.v1.schema.json)、[记录 Schema](../contracts/training-record.v1.schema.json) 和[两组示例](../contracts/examples) 放入独立的适配器测试中，保留相应的 Arena 提交号。JSONL 消费器只需 Python 3.11+ 标准库。Parquet 额外需要 PyArrow，读取时不要使用禁用第三方包加载的 `-S`。

## 文件与字段

使用不可变的 SFT 导出副本。清单摘要和来源许可应通过可信渠道核对，分片的内容摘要只用于验证一致性。独立读取时无法从摘要推出授权，也无法独自重建训练集与保留集之间的分组关系。

| 位置 | 接收方检查 |
| --- | --- |
| `manifest.json` | `schema_version` 为字符串 `1.0`。核对 `dataset` 的 ID、版本和摘要，限定 `purpose=sft`、`split=train`、验证策略和总条数 |
| `files` 中的分片 | 文件名为 `train-00000.jsonl` 或 `train-00000.parquet` 等，位于清单同级。核对字节 SHA-256、条数和全局记录 ID 唯一性 |
| `context` | 有序消息，每条由角色和有序文本片段组成。保留已有的错误尝试与公开反馈作为历史上下文 |
| `target` | 唯一学习目标。首轮代码生成的内容是完整 Python 源码。补丁和工具调用按目标类型另行路由 |
| `evidence`、`provenance` | 只用于审核与溯源。已验证记录须具备通过判定、评测、候选与样本引用。每个引用的 `digest` 为 64 位小写十六进制 |

JSONL 使用 UTF-8，每行一条记录。Parquet 的 `context`、`target`、`evidence`、`provenance` 四列使用 JSON 字符串，解析后与 JSONL 共用记录 Schema。v1.0 消费器严格校验字段，尚不支持的版本、额外字段或非文本内容须先升级适配器。

## 将一条记录交给模型

在 Arena 根目录下可用 `from contracts.read_sft import iter_records, validate_supervision`。连续迭代前会先完整检查一次导出，发现最后一个分片损坏时，首条样本也不会交给训练器。检查只在内存中保留 ID 集合和当前分片的读取批次。迭代期间不要替换文件。

```python
from contracts.read_sft import iter_records, validate_supervision

for row in iter_records("contracts/examples/sft-v1", allow_unverified=True):
    messages = [
        {"role": m["role"], "content": "".join(p["text"] for p in m["content"])}
        for m in row["context"]
    ]
    if row["target"]["kind"] != "code":
        raise ValueError("Expected code generation")
    answer = row["target"]["content"]

# 人工 Token 示例。第 0、1 位来自提示，2、3 位是目标，4 为补齐。
validate_supervision(
    input_ids=[11, 12, 21, 22, 0],
    labels=[-100, -100, 21, 22, -100],
    target_start=2,
    target_tokens=2,
)
```

Mind 将 `messages` 和一次目标回复交给所选模型的模板。记录 ID 留在采样日志中，学习输入只包含允许的消息。按实际模板化后的 Token 序列确定目标区间，避免分别分词后边界错位。上例检查的是常见因果语言模型内部移位前的标签。用截断前的区间长度检查截断后的序列，在组批前单条验证。模型如需监督结束符，应明确将其纳入目标区间。

## 单轮代码基线

推荐先固定发布版本和独立任务清单。对可执行 Python 算法题，Arena 的 [code_messages](../lightningarena/agents.py#L205) 为监督样本和推理共用同一套公开提示。系统消息给出函数或标准输入输出的要求。用户消息保存题意、接口、签名、初始代码和公开样例。Mind 应原样保留消息顺序和内容，不追加题解、评测证据或额外工具说明。

目标与推理结果均为完整的 Python 源码，不带 Markdown 围栏或 JSON 工具包装。[RawCodeAgent](../lightningarena/agents.py#L227) 将生成内容作为一次写入，由 Arena 负责提交和独立判题。空输出、格式失败、候选错误和执行故障分别追踪。上方最小样例只检查文件和掩码约定，不代表真实模型的基线提示。

## 首次真实联调的验收

1. 在 Mind 的 CI 用同版样例验证正常读取、策略拒绝、摘要不符、重复 ID、未知版本和截断目标。记录数据集引用、清单摘要、模型与分词器版本、模板及实际保留和丢弃的条数。
2. 确认模型能在目标区间产生有效损失，历史 assistant 内容、工具反馈和补齐位置保持屏蔽。按实验配置独立统计因超长、空目标等原因被过滤的样本。
3. 用同一套任务版本、解题策略、输出格式、解码参数和预算对比基础模型 M0 与微调模型 M1。Mind 写入实际使用的 `used_dataset` 关系，记录检查点引用。验证和测试样本不回流训练。
4. 在线采样另按[会话与推理约定](architecture/session-and-inference.md)接入。不得从 SFT 文本猜测原始采样概率，私有验收材料不交给训练器。

每次采样保留 `episode_id`、`call_id` 和实际采样权重的 `policy_version`，重试另记调用。核对返回的模型版本、推理结束原因和真实 Token 消耗。采样端无法提供的信息保持缺失，不要根据当前最新权重补填历史策略版本。
