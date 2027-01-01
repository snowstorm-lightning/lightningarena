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
