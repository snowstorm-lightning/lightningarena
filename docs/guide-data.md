# 从数据导入到训练交接

[来源与缓存](guide-sources.md) · [验收路线](roadmap/v0.2.md) · [Mind 读取端](guide-mind.md) · [对照评测](guide-comparison.md)

只需验证两端约定时，在已有判题镜像的环境运行 `uv run python contracts/preflight.py`。要理解导入、发布和导出之间的区别，可按下文逐步运行。所有示例都不需要启动 Web、数据库或队列。

## 从一条自有样本开始

从仓库根目录执行。示例在临时目录生成独立检查输入，不从 OJ 取用户数据。重复运行时换用新目录。

```bash
docker image inspect lightningarena-judge:latest --format '{{.Id}}'
export ARENA_DATA_HOME=$(mktemp -d)
uv run python - <<'PY'
import json
import os
import secrets
from pathlib import Path

n = 1 + secrets.randbelow(100000)
row = {
    "id": "increment",
    "instruction": "Return the integer increased by one.",
    "interface": "function",
    "signature": "def increment(n)",
    "samples": [{"input": "0", "output": "1"}],
    "checks": [{"input": str(n), "output": str(n + 1)}],
    "solution": "def increment(n):\n    return n + 1\n",
}
path = Path(os.environ["ARENA_DATA_HOME"]) / "original.jsonl"
path.write_text(json.dumps(row) + "\n", encoding="utf-8")
PY

uv run arena data import original "$ARENA_DATA_HOME/original.jsonl" \
  --split train --license self-authored --allow evaluate train export
uv run arena data publish coding v1 "$ARENA_DATA_HOME/imports/original" --verify --jobs 2
release="$ARENA_DATA_HOME/datasets/coding/v1"
uv run arena data list
uv run arena data inspect "$release"
uv run arena data validate "$release"
uv run arena data export "$release" "$ARENA_DATA_HOME/exports/coding-v1"
uv run python -I -S contracts/read_sft.py "$ARENA_DATA_HOME/exports/coding-v1"
```

预期最后一行报告协议 `1.0`、一条记录、`verified_only=true`。只有 `exports/coding-v1/` 可交给训练端。上面的数据用于说明格式，单个检查无法证明所有输入上的正确性。长期保存时为 `ARENA_DATA_HOME` 选择受控持久目录，默认是 `~/data/lightningarena`。缓存位于 `ARENA_CACHE_HOME`，默认是 `~/.cache/lightningarena`，可以和正式版本分开管理。

| 阶段 | 产物和检查 |
| --- | --- |
| `import` | `imports/<名称>/` 保存规范化的私有数据和来源关系。外来验证标签没有效力 |
| `publish` | `datasets/<名称>/<版本>/` 包含 `manifest.json`、`examples.jsonl` 和 `relations.jsonl`。可指定多个导入目录，拒绝覆盖已有版本 |
| `publish --verify` | 在 Docker 中复验具备条件的参考解，按 `--jobs` 限制并行数。检查摘要、验收结论和候选身份与数据版本关联 |
| `validate` | 检查文件摘要及记录，汇总验证状态。加 `--verify` 会重新运行验收，保留原版本。要固化新结果，从原导入发布新版本 |
| `export` | 生成独立清单与分片。默认仅训练划分中获准训练和导出且已通过验收的目标。`--shard-size` 控制每片条数，`--format parquet` 需 `uv run --extra data` |

导入与发布目录都可能含参考解和私有测试，必须留在可信侧。摘要可检出意外改动，来源、权限与清单身份需另外确认。

## 选择来源和用途

```bash
uv run arena data import oj --provider oj --interface function --allow evaluate
uv run arena data import oj-stdio --provider oj --interface stdio --allow evaluate
uv run --extra data arena data import mbpp google-research-datasets/mbpp \
  --provider huggingface --revision 4bb6404fdc6cacfda99d4ac4205087b89d32030c \
  --subset full --split train --adapter mbpp --mode cached --limit 6 --allow evaluate
```

- [OJ](guide-oj.md) 默认放入 `regression`。两种接口共享来源组。上面的 MBPP 命令仅取六条做转换检查，限制条数不保证减少底层下载量。其他选项见[数据源](guide-sources.md)、[算法任务](guide-algorithms.md)、[竞赛任务](guide-contests.md)和[GitHub 修复任务](guide-repository.md)。
- 远程数据显式选定来源划分与版本。`cached` 填充缓存，`offline` 使用已缓存文件，`stream` 直接读取。发布时同一 ID、来源组或规范化题面跨划分会被拒绝。同内容同权限的副本计入 `duplicates`，权限冲突时拒绝合并。跨版本、近似题和翻译题仍需独立审核。训练集与保留集应一起检查，分开发布不会自动检查对方。
- 每行的 `allowed_uses` 只能缩小导入时的授权。默认不授予用途。`evaluate` 允许评测，`external_model` 允许调用模型端点，`train` 和 `export` 用于训练导出。后三者要求记录已核实的许可或授权说明。只填 `--license` 不会自动赋权。勿把公开下载等同于训练或分发许可。
- 记录中 `instruction` 和 `samples` 必须可向解题方展示，`checks` 只交给评测器。导入器能检查结构与部分重叠，无法辨认题面中误写的答案、敏感信息或提示注入。先审核输入。

## 复用同一份数据

[Dataset](../lightningarena/data/dataset.py) 提供 `examples()` 和 `get(id)`。同一条 [Example](../lightningarena/data/records.py) 通过 `task()` 构造公开任务，通过 `evaluator()` 选择授权验收材料。可信调度端应分开传递这两者。确认评测及外发许可后，可使用 `arena run <id> --release <目录> --agent code --model "$MODEL" --base-url "$ENDPOINT"` 运行单题。使用 `arena data recheck <目录> <id> <运行目录>` 复验冻结候选。批量对照见[模型评测](guide-comparison.md)。

默认导出参考解。`--run <运行目录>` 可重复指定经审核的成功运行，需核对任务身份、候选与验收记录。额外指定 `--kind repair` 或 `--kind tool_call` 和 `--step N` 时，目标来自已解析动作，最终候选通过无法证明某一步的贡献。此类导出需要生产和消费两端显式允许 `--allow-unverified`。此选项也允许未验证的参考解，仍会排除验收失败的参考解。首轮训练建议保留严格模式。

训练端按[协议](guide-mind.md)读取清单和目标。数据来源与实际使用的区别、跨项目关系写入规则见[溯源指南](guide-lineage.md)。
