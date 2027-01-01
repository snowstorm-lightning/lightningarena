# 外部采样器如何驱动 Arena 会话

[三项目分工](architecture/lightning-integration.md) · [交互设计](architecture/session-and-inference.md) · [离线 SFT](guide-mind.md) · [Session 实现](../lightningarena/session.py) · [一致性测试](../tests/test_session.py)

同一套 Agent 可以通过 `run_async` 自行调用模型，也可以用 `Session` 在每次模型请求处暂停，让外部采样器安排生成。两者共享 [EpisodeRunner](../lightningarena/execution.py) 及其计量、动作校验、沙箱、候选冻结与独立验收路径。当前交付的是单进程异步 Python 接口。Mind 无需导入 Arena 内部类，未来可在双方之间传递下面的 JSON 结构。此处不包含远程服务或真实模型训练。

## 用固定回复模拟一次采样

先确认已安装 SDK、Docker 可用且本地已有 `lightningarena-judge:latest`。从仓库根目录使用 `uv run python` 运行以下代码。示例使用公开演示任务和预设答案，生成的提交在 Docker 内独立验收。

```python
import asyncio

from lightningarena.agents import RawCodeAgent
from lightningarena.examples import TWO_SUM
from lightningarena.model_clients import Response
from lightningarena.session import Session
from lightningarena.tasks import load_task


async def main():
    task = load_task("two-sum")
    async with Session(task, RawCodeAgent(None), model="fixture") as session:
        state = await session.start()
        while not state.done:
            pending = state.request
            wire = pending.to_dict()
            print(wire["request_id"], wire["step_id"])
            reply = Response(TWO_SUM, model="fixture", policy_version="fixture-v1")
            state = await session.advance(pending.request_id, reply)
        result = state.result
        print(result.episode_id, result.evaluation_verdict, result.calls, result.steps)


asyncio.run(main())
```

成功时最后三项为 `ac 1 2`。模型只生成一次代码，写文件和自动提交各占一个环境步骤。默认在 `.arena/runs/<episode_id>/` 保存轨迹，私有验收材料独立存放。传 `output=None` 可关闭运行目录写入。若 Docker 或任务初始化失败，`start()` 可以直接返回终态。

| 策略 | 回复的公开内容 |
| --- | --- |
| `RawCodeAgent(None)` | 算法题的一份完整 Python 源码，使用与离线训练样本一致的公开提示 |
| `SingleShotAgent(None)` | 一次 `write_file` 或 `apply_patch` 的 JSON 动作，由 Arena 自动提交 |
| 默认 `CodingAgent` | 每轮一个 JSON 动作，允许读文件、修改代码、运行公开测试和显式提交 |

`None` 表示由外部驱动提供模型输出。会话复制传入策略的配置并替换模型客户端，原策略仍可用于普通运行。自定义 Agent 应在 `reset` 中初始化每次尝试的可变状态。

## 请求与回复如何对齐

`pending.to_dict()` 可直接 JSON 序列化。Mind 端可以将[请求 Schema](../contracts/session-request.v1.schema.json)、[回复 Schema](../contracts/session-response.v1.schema.json)及配套的[合成请求](../contracts/examples/session-v1/request.json)和[合成回复](../contracts/examples/session-v1/response.json)纳入自己的适配器测试。样例使用固定 ID，真实运行必须回传本次请求的 ID。以下字段属于请求协议 1.0。

| 字段 | Mind 侧用途 |
| --- | --- |
| `schema_version`、`model` | 检查协议版本与请求的模型标识，按实际可用的模型和模板分组 |
| `episode_id`、`call_id`、`request_id` | 按尝试和调用关联采样证据。原样返回请求 ID，禁止仅按批次中的位置匹配 |
| `step_id` | 记录本次决策对应的环境步骤。格式纠正可能令多次调用共用一个步骤 |
| `request.messages`、`request.parts` | 有序对话消息和附加内容。默认只接受文本，制品引用本身不授予读取或外发权限 |
| `request.temperature`、`request.max_tokens`、`request.omitted_pairs` | 采样参数、最大生成量和 Arena 已裁去的历史轮数 |

接收方使用实际模型的模板和分词器检查长度。超限时明确报告错误，禁止静默截断。将模型输出映射到 `Response(text, model, finish, tokens, policy_version)`。仅 `text` 必填，`tokens` 指实测总用量，未知时留空，Arena 会另外记录估算量。`policy_version` 记录实际采样权重的版本。记录中不写入未公开推理、服务密钥或逐 Token 概率。训练端按授权自行保留采样证据，按实验策略计算训练奖励和损失。

若跨进程传输 JSON，可将单次采样示例中的 `advance` 替换为 `advance_dict`。主调方只提供解码后的公开回复字段。版本、请求 ID、字段或类型错误会触发 `ValueError`，不会消费待回复请求。

```python
payload = {
    "schema_version": "1.0",
    "request_id": wire["request_id"],
    "response": {"text": TWO_SUM, "model": "fixture", "policy_version": "fixture-v1"},
}
state = await session.advance_dict(payload)
```

## 一批会话如何并行

保留上例的导入语句和末尾的 `asyncio.run(main())`，把中间的 `main` 换为以下代码。两份回复即使乱序到达，也会关联正确的任务尝试。两个模拟策略分别应得到 `ac` 和 `wa`。

```python
from lightningarena.session import run_batch


async def sample(batch):
    return {
        p.request_id: Response(
            TWO_SUM if p.model == "good" else "def two_sum(nums, target): return []"
        )
        for p in reversed(batch)
    }


async def main():
    task = load_task("two-sum")
    sessions = [Session(task, RawCodeAgent(None), model=m) for m in ("good", "bad")]
    results = await run_batch(sessions, sample, max_batch_size=2)
    print([result.evaluation_verdict for result in results])
```

`run_batch` 按输入顺序返回结果，限制同时运行的会话数，并优先采样已经就绪的请求。持有容器或模型并发许可的会话不必等整批就绪。采样器须异步返回所有请求 ID 的映射。单个请求永久失败可返回对应 ID 和 `None`。短暂服务故障可抛出 `TemporaryModelError`，Arena 在独立预算内有限重试。丢失或多出请求 ID 会终止本批并清理活动会话。

## 失败、取消与重发

- 单会话调用 `await session.fail(request_id, retryable=True)` 可报告临时故障。重试会产生新的调用 ID，调用与 Token 预算均计量。永久失败省略 `retryable`。
- 重复或错误 ID 触发 `ValueError`，不会重复执行动作。可用 `await session.current()` 获取当前请求或已完成结果。仅支持同一进程内查询。
- 等待模型期间总时间预算持续生效。迟到回复不能重新激活已超时的尝试。外部采样器应支持取消并自行约束推理超时。
- 离开 `async with` 时会等待会话清理。手工管理时须在 `finally` 中调用 `await session.close()`。`result.cleanup_failed` 需单独检查。模型故障或未提交前截断不能记为候选答案错误。

本地验收使用 `ARENA_TEST_DOCKER=1 uv run pytest tests/test_session.py`。固定回复验证调用路径和隔离性，真实模型、远程推理及 Mind 的训练采样仍须分别联调。
