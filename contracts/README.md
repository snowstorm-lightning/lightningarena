# LightningMind 重构时从这里开始

这里的文件描述跨仓库交互。Mind 可固定本目录对应的 Arena 提交，独立实现适配器与测试。无需共享数据库、ORM、训练框架或安装另一个项目。协议版本 `1.0` 与 Arena 应用版本 `0.2.0` 分别演进。

| 验收顺序 | 输入与预期 | 细节 |
| --- | --- | --- |
| 1. 严格读取 | [已验证样例](examples/sft-v1-verified) 接收 1 条，[未验证样例](examples/sft-v1) 默认拒绝 | [清单](manifest.v1.schema.json) · [训练记录](training-record.v1.schema.json) · [标准库参考实现](read_sft.py) |
| 2. 监督区间 | 只有最终目标参与监督。截断损失目标、空目标、上下文或补齐泄漏须记录并拒绝 | [Mind 操作指南](../docs/guide-mind.md) · [参考测试](../tests/test_mind_contract.py) |
| 3. 训练与评测 | 真实训练时记录实际使用的数据和初始化权重，按相同条件测量 M0 与 M1 | [关系文件](../docs/guide-lineage.md) · [对照命令](../docs/guide-comparison.md) |
| 4. 外部采样 | 用[请求](examples/session-v1/request.json)和[回复](examples/session-v1/response.json)验证关联 ID，之后再接批量推理 | [请求结构](session-request.v1.schema.json) · [回复结构](session-response.v1.schema.json) · [会话示例](../docs/guide-session.md) |

在 Arena 根目录或持有相同 `contracts/` 目录的独立工作区运行。第一条应成功，第二条应以非零退出，第三条显式接受未验收的合成样例。三个命令都不需要 Docker。

```bash
uv run python -I -S contracts/read_sft.py contracts/examples/sft-v1-verified
uv run python -I -S contracts/read_sft.py contracts/examples/sft-v1
uv run python -I -S contracts/read_sft.py contracts/examples/sft-v1 --allow-unverified
```

[preflight.py](preflight.py) 仅在 Arena 侧运行，可用本机 Docker 和合成回复重新生成严格导出并检验对照评测。该脚本不会生成真实训练事件。样例可用于检查文件格式和模型模板，不用其衡量模型能力。

## Mind 如何回写数据引用

真实训练完成后，Mind 依据实际消费清单写入自己的 `relations.jsonl`。示例函数只依赖标准库，参数 `manifest` 是完成校验的清单字典。`run_id` 与 `run_version` 应从实际训练记录取得。单条关系只说明该次训练使用了这个版本，还要单独记录分片、实际样本 ID、过滤情况和随机种子。

```python
import hashlib
import json

def used_dataset(manifest, run_id, run_version):
    fact = {
        "schema_version": "1.0",
        "type": "used_dataset",
        "source": {"project": "mind", "kind": "training_run",
                   "id": run_id, "version": run_version},
        "target": manifest["dataset"],
        "producer": "mind",
    }
    data = json.dumps(fact, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return {"id": hashlib.sha256(data.encode("utf-8")).hexdigest(), **fact}
```

每条关系写成一行 UTF-8 JSON。用 `arena data relations merge index.jsonl mind.jsonl --producer mind` 做兼容性测试。模型模板、分词结果、采样概率和权重只由 Mind 持有。若要调整协议，先固定能重现差异的样例，双方同时验证版本行为，再发布兼容变更。

## 可直接交给 LightningMind 工作区的任务说明

> 先读 LightningMind 的工程约定和真实代码，再只读参考同级 lightningarena 仓库中的 contracts/README.md、docs/guide-mind.md、docs/guide-comparison.md 和 docs/architecture/lightning-integration.md。以开源模型单轮 Python SFT 为第一条真实训练链路，同时保留自研模型路线。请独立设计 Mind 的训练与推理模块，不依赖 Arena 内部类、数据库或私有评测材料。先用协议 1.0 的正反样例验证数据读取，再用选定模型的真实模板和分词器检查监督区间、截断和组批。记录实际消费的数据版本、训练配置、基础权重和新检查点，提供可供 Arena 同条件评测的 M0、M1 推理入口。预留按请求 ID 关联外部采样与策略版本的能力。区分协议测试、真实推理、真实训练和真实对照。先说明现状、重构边界、验收步骤与需确认的模型和算力预算，避免改动 Arena 或提前实现 Lab。
