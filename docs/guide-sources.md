# 从本地、Hugging Face、ModelScope 和 GitHub 读取数据

[数据设计](architecture/programming-data.md) · [Source 实现](../lightningarena/data/sources.py) · [格式读写](../lightningarena/data/source_formats.py) · [离线回归](../tests/test_data_sources.py)

`Source.rows()` 每次迭代返回一条原始记录。输入文件可以包含答案和测试材料，原始行只供受信任的导入端使用。分发时请使用已审核的训练导出。无需启动 API、数据库或云端存储。

## 双渠道读取同一批 MBPP 样本

下面的命令在仓库根目录运行。Parquet 读写需要 `data` 可选依赖。示例使用两份固定的公开提交和临时缓存，核对 [Hugging Face 上的 MBPP](https://huggingface.co/datasets/google-research-datasets/mbpp) 与 [ModelScope 上的 MBPP](https://www.modelscope.cn/datasets/google-research-datasets/mbpp)。仅输出数量与规范化记录摘要。

```bash
uv run --extra data python - <<'PY'
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory

from lightningarena.core import digest
from lightningarena.data.sources import Source

revisions = {
    "huggingface": "4bb6404fdc6cacfda99d4ac4205087b89d32030c",
    "modelscope": "de3ae995c4a2b8144724c6e0292e0b510e478765",
}
checks = set()
with TemporaryDirectory() as cache:
    for provider, revision in revisions.items():
        source = Source(provider, "google-research-datasets/mbpp",
                        revision=revision, subset="full", split="train",
                        cache_dir=Path(cache))
        for mode in ("cached", "offline", "stream"):
            rows = list(replace(source, mode=mode).rows())
            result = len(rows), digest(rows)
            checks.add(result)
            print(provider, mode, *result)
assert len(checks) == 1
PY
```

此处仅因分片较小才使用 `list` 做完整比对。对大数据集直接迭代，按行处理。上述两个版本的 `full/train` 分片实测各 374 条，内容摘要一致，不能将两个渠道重复计入训练样本。其他版本或划分还需独立核对。保持原数据集的划分，单独审核许可、来源标注和训练用途。

## 选择来源

| `provider` | `location` | 其他选项 |
| --- | --- | --- |
| `local` | 单个本地普通文件路径 | 直接读取原文件，拒绝文件符号链接 |
| `huggingface`、`modelscope` | `owner/repo` | 指定 `revision`。可用 `subset` 和 `split` 发现分片，也可用 `file` 精确指定仓库内的文件 |
| `github` | `owner/repo` | 指定 `revision` 和仓库内的文件路径 `file` |
| `github-release` | `owner/repo` | `revision` 为发行标签，`file` 为单个资产文件名 |

只读取公开 HTTPS 数据文件，不导入仓库中的加载脚本。远端用单段版本名，正式实验建议使用提交摘要。常见分片如 `full/train-00000-of-00001.parquet` 和 `data/train.jsonl` 可自动发现。自定义目录和命名请直接传 `file`。显式选择标准命名的远程分片时，文件名与 `split` 冲突会立即报错。非标准命名仍需人工核对划分。一次显式请求不会自动切换来源。

支持 UTF-8 JSONL、JSONL.gz、单个 JSON 对象或对象数组、Parquet。通用压缩包和整仓库的导入不属于本文件读取器。读取端只解析数据，候选代码与外部测试执行仍须通过隔离环境。

以下两种 GitHub 路径已分别实测流式解析 164 行。它们来自相同题源，保留在测试用途，不得作为两份独立训练来源。此示例只验证原始文件读取，未对其进行格式转换或判题。

```python
from lightningarena.data.sources import Source

for provider, repo, revision, file in [
    ("github", "openai/human-eval", "b9453e8f1865df0a0057a1383767caa400acfbcf",
     "data/HumanEval.jsonl.gz"),
    ("github-release", "evalplus/humanevalplus_release", "v0.1.10",
     "HumanEvalPlus-Mini.jsonl.gz"),
]:
    source = Source(provider, repo, revision=revision, file=file, mode="stream", split="test")
    print(provider, sum(1 for _ in source.rows()))
```

## 缓存、流式处理与持久化

| 模式 | 行为 |
| --- | --- |
| `cached`（默认） | 按远端完整地址缓存清单和文件，下载完成后原子发布本地副本，每次读取核对 SHA-256 |
| `offline` | 复用相同来源、版本和文件选择对应的缓存，不发起 HTTP 请求。缺失或损坏时失败 |
| `stream` | JSON 逐条解析，Parquet 通过 HTTP Range 读取元数据与列块。服务端不支持 Range 时显式失败。小分片可能被整段读取，不写入缓存 |

缓存根目录依次取 `cache_dir`、`ARENA_CACHE_HOME`、`~/.cache/lightningarena`。正式发布的数据集位于独立存储，清理缓存不会移除这些版本。可变分支和标签的缓存不会自动刷新，建议固定不可变版本。

有可信文件摘要时可传 `sha256`，使用 64 位小写十六进制。它只对应单个文件的原始字节。远端文件需要先完整校验时请选择 `cached` 或 `offline`。缓存内部记录的摘要只能发现内容变化，无法替代来源验证。

可用 `write_parquet(path, rows)` 将结构一致的记录迭代器按批写入新文件。目标已存在、输入为空或列转换导致字段丢失时写入失败。写出单个分片不会自动创建正式数据集、授予训练权限或获得验证结论。
