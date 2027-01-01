# 外部 Python 算法任务的输入与验收

[编程数据设计](architecture/programming-data.md) · [内置 OJ 适配器](guide-oj.md) · [MBPP 转换器](../lightningarena/data/mbpp.py) · [回归测试](../tests/test_external_algorithm.py)

## 标准化后怎样执行

一份 [Example](../lightningarena/data/records.py) 可以同时含有题面、参考解和验收材料。调用 `example.task()` 只取公开任务。调用 `example.evaluator()` 时需要具备评测授权和独立检查条件。判定绑定任务与候选摘要、检查摘要和评测器版本。下面的示意假设已经取得一条获准评测的样本。

```python
from lightningarena.data.dataset import verify_reference


async def check(example):
    if not example.ready:
        return "unverifiable"
    result = await verify_reference(example)
    return result["verification"]
```

只有实际通过独立验收的候选才有通过证据。未执行、缺少参考解、缺少评测权限、题目无效或基础设施不可用时，不应把答案记为错误。缺少公开样例时，Agent 运行测试会收到无公开用例的反馈。

| 接口 | 输入 | 输出 |
| --- | --- | --- |
| `function` | Python 函数签名，例如 `def echo(value)`。建议每个位置参数占一行，使用 JSON 编码，保留字符串引号 | 无返回注解的动态函数按 JSON 序列化真实返回值。带注解的 OJ 题沿用原有包装规则 |
| `stdio` | 将用例输入原样传入程序的标准输入 | 读取标准输出，支持多行文本与 JSON 比较 |

公开运行和可信验收共用程序包装和结果比较。结果按去除首尾空白的文本或 JSON 值比较，布尔值与数值保持区分。Two Sum 专门检查索引列表。一次提交先冻结 `solution.py`，再在全新 Docker 容器中执行各项检查。控制端持有预期结果，独立验收仅返回聚合结论。新增测试不得将外部程序或断言交给宿主机执行。

## MBPP 的可转换范围

`mbpp.normalize(row)` 接受 `full` 的 `text` 或 `sanitized` 的 `prompt`，按相同的 `task_id` 生成 `mbpp-<id>`。读取参考代码的语法树，提取目标函数名和位置参数名，保留原解答供授权验证。相同题目的多个版本应划入同一来源组。

当前只接收对同一函数的直接调用与字面量相等的断言。例子采用人为构造的数据。

```python
from lightningarena.data.mbpp import normalize

row = normalize({
    "task_id": 12345,
    "text": "Return the input unchanged.",
    "code": "def echo(value): return value",
    "test_list": ["assert echo(1) == 1", "assert echo(2) == 2"],
})
assert row["signature"] == "def echo(value)"
assert len(row["samples"]) == len(row["checks"]) == 1
```

转换器按输入去重，第一条用作公开样例，其余作为隔离验收检查。原始 MBPP 检查是公开基准材料，即使求解时不提供给 Agent，也不能据此宣称完全盲测。训练、验证、测试和提示示例应保留来源划分。

遇到依赖初始化代码、导入、复合断言、关键字调用、参数不匹配、冲突预期或无法无损表示的字面量时，保留编程样本，放弃本行自动验收。避免跳过难以转换的检查后错误标记整条解答已通过。日志、模型请求和训练导出不得直接写入含有验收材料的原始记录。

## 从 GitHub 导入 HumanEval 进行评测

[HumanEval 适配器](../lightningarena/data/humaneval.py)针对 [OpenAI 公开发布的 Python 数据](https://github.com/openai/human-eval/tree/b9453e8f1865df0a0057a1383767caa400acfbcf) 设计。以下命令将流式读取的结果写入本机新集合，默认使用 `~/data/lightningarena`。已有同名集合时请使用新名称。

```bash
uv run arena data import humaneval-test openai/human-eval \
  --provider github --revision b9453e8f1865df0a0057a1383767caa400acfbcf \
  --file data/HumanEval.jsonl.gz --split test --mode stream \
  --adapter humaneval --allow evaluate
```

- 按原题编号分组，强制保留在 `test`。即使调用方误传训练或导出授权，导入后也不能成为 SFT 样本。向外部模型发题还需显式取得并记录对应授权。
- 公开题面使用 `prompt`，函数名来自 `entry_point`。参考程序由题面和 `canonical_solution` 拼接。参考答案、`test` 模块及转换出的检查不会加入公开任务或代理请求。
- 仅解析 `check(candidate)` 中可完整转换的直接等值断言。遇到循环、动态生成输入、复合判断或不支持的对象时整题保留为不可自动验收。所有可转换的断言都放在独立验收侧，不抽作公开样例。
- 这是一组可复验的公开基准题。可转换子集的成绩应注明覆盖率，不能代替完整 HumanEval 或用来证明模型未见过这些题。可见性和训练隔离回归见[适配器测试](../tests/test_humaneval.py)。

## 已验证的转换范围

2027-01-01 在本机临时目录读取以下固定快照，仅授权评测。每道可转换题均冻结原始参考解，并按输入分别启动独立 Docker 容器复验。统计不包含模型生成或训练。

| 数据来源 | 导入条数 | 可验收 | 实际检查数 | 参考解通过 | 保留为不可验收 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 内置 OJ 函数快照 | 108 | 108 | 222 | 108 | 0 |
| [MBPP 完整版训练划分](https://huggingface.co/datasets/google-research-datasets/mbpp/tree/4bb6404fdc6cacfda99d4ac4205087b89d32030c/full) | 374 | 297 | 891 | 297 | 77 |
| 上述 GitHub HumanEval 测试划分 | 164 | 102 | 716 | 102 | 62 |

保留的未转换条目不能直接记为错误答案。后续新增语法时，需要核对新用例转换是否保持原语义，并单独报告新增覆盖率。
