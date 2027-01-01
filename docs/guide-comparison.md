# 用同一份任务对照 M0 和 M1

[数据与溯源](architecture/programming-data.md) · [Mind 训练数据接口](guide-mind.md) · [测量实现](../lightningarena/data/measure.py)

`arena data measure` 从已发布的数据集选择一个划分，每题执行一次。默认 `--agent code` 使用单轮纯 Python 输出，`--agent coding` 支持多轮动作。两者都经过 SDK 预算控制、候选冻结和独立 Docker 评测。以下命令不依赖 Web、PostgreSQL 或 Mind。

## 跑通一次模拟对照

先确认本机已有判题镜像。下面用临时目录创建一道回显任务，验收输入在本地生成。两份模拟回复都由人工预设。

```bash
docker image inspect lightningarena-judge:latest --format '{{.Id}}'
work=$(mktemp -d)
uv run python - "$work" <<'PY'
import asyncio
import json
import secrets
import sys
from pathlib import Path
from lightningarena.data.dataset import ingest, publish

root = Path(sys.argv[1])
value = secrets.token_hex(10)
row = {
    "id": "echo",
    "instruction": "Read one line and print it unchanged.",
    "interface": "stdio",
    "checks": [{"input": value, "output": value}],
}
draft = ingest("fixture", [row], split="demo", root=root, allowed_uses=["evaluate"])
asyncio.run(publish("echo", "v1", [draft], root=root))
for key, source in [("before", "print(0)"), ("after", "print(input())")]:
    record = {"id": "echo", "origin": "mock", "code": source}
    (root / f"{key}.jsonl").write_text(json.dumps(record) + "\n")
PY

release="$work/datasets/echo/v1"
uv run arena data measure "$release" --split demo --answers "$work/before.jsonl" --output "$work/M0"
uv run arena data measure "$release" --split demo --answers "$work/after.jsonl" --output "$work/M1"
uv run arena data compare "$work/M0/report.json" "$work/M1/report.json"
```

预期 `origin` 为 `mock`，`gained` 含 `echo`。这验证了已知错误和正确的程序在真实沙箱中能得到不同判定。没有进行模型训练或推理。对于多轮模拟，每行用 `responses` 数组替换 `code`，依次提供模型回复字符串或 JSON 动作对象。

## 接入真实推理服务

选择同时获准 `evaluate` 和 `external_model` 的独立保留集。命令会先检查整个选区的授权。上面的本地模拟任务只有评测许可，不能向端点发送。配置可信的 OpenAI 兼容端点，按需设置 `ARENA_MODEL_API_KEY`。使用可追溯到具体检查点的模型标识，并记录实际部署版本。

```bash
uv run arena data measure "$HOLDOUT" --split test --model "$M0" --base-url "$ENDPOINT" --output .arena/m0
uv run arena data measure "$HOLDOUT" --split test --model "$M1" --base-url "$ENDPOINT" --output .arena/m1
uv run arena data compare .arena/m0/report.json .arena/m1/report.json
```

单轮和多轮、模拟回复和实际 API 调用分别比较。`openai_compatible` 只标记调用路径，无法仅凭端点名称证明权重身份。报告中不保存 API 密钥、端点地址、参考解或私有用例。每题的运行证据位于 `runs/<episode_id>/`，可能包含获准使用的题面和模型生成内容，单独核对导出与训练权限。

## 解释结果

- `--limit N` 按发布顺序在所选划分取前 N 条，再将缺少独立判定条件的 ID 列在 `controls.skipped_uncheckable`。实际尝试总数排除这些条目。模拟文件必须为每个可评测 ID 恰好提供一条记录。
- `coverage` 为有效判定数除以实际尝试数。报告同时给出全部尝试成功率、有效判定成功率、失败归属及用量缺失比例。只要有尝试缺少有效判定，测量命令写出报告后返回 1。有效的错误答案不会令命令失败。
- 对照检查数据版本、任务与验收材料摘要、Agent、预算、生成参数、调用方式、SDK 实现和判题镜像。只有两边都有判定时才计入 `gained` 和 `lost`。缺少任意一边判定的任务列入 `ungraded_pair`。
- 输出目录必须全新。报告摘要用于检测意外更改，来源可信性仍需另行确认。模拟对照和公开题集上的相对变化不能直接证明泛化能力提高。
