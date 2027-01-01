# 从内置 OJ 题库读取编程样本

[数据与溯源](architecture/programming-data.md) · [平台适配器](../backend/scripts/arena_catalog.py) · [回归测试](../tests/test_arena_catalog.py)

适配器只读本次安装携带的 [OJ 种子目录](../backend/scripts/seed_data.py)。它不连接数据库，不执行初始化脚本，也不读取用户提交或草稿。下例在仓库根目录运行，仅显示汇总数量。

```bash
uv run python - <<'PY'
from collections import Counter
from backend.scripts.arena_catalog import rows

for interface in ("function", "stdio"):
    summary = Counter()
    for item in rows(interface):
        summary["problems"] += 1
        summary["with_solution"] += bool(item["solution"])
        summary.update(item["issues"])
    print(interface, dict(summary))
PY
```

## 两种接口如何对应

| 字段 | 函数题 | 标准输入输出题 |
| --- | --- | --- |
| `id` | 题目原始 slug，以保留节点类等专用包装 | 原始 slug 加 `-stdio` |
| `source_id` / `group_id` | 原始 slug / `oj-` 加原始 slug | 与同一题的函数版本相同 |
| `solution` | 内置 Python 函数参考解 | 没有原生程序时为空，标注 `missing_solution` |
| 测试视图 | 公开和验收分别选取函数视图 | 仅在本适配器将 OJ 的 `acm` 映射为 `stdio` |

当前的 108 道题均有函数参考解和两种输入输出视图。标准输入输出版本仍可接收单独生成的候选。两种接口应按同一来源组划分，分别验证。参考解存在只说明可送验，不能据此标记通过或授权训练。

## 可信导入边界

- 原始行含可信验收材料，禁止直接输出、分发或传给模型。题面、初始文件和 `samples` 可用于构建公开任务，`checks` 仅交给独立评测器。数据集发布、训练与外发还须分别核对授权。
- 导入器使用已记录输入和预期输出，跳过会运行参考解生成新用例的种子扩增流程。公开与私有划分均取源标志和平台可见策略的交集，排除平台已公开输入的重复项。因此样例和独立验收覆盖率可能低于线上 OJ。
- `issues` 记录缺少接口、参考解、样例或验收材料等情况。如缺少所选接口的测试视图，清空该条的测试集合并标记 `missing_case_view`，避免以不完整的数据作成功判定。候选代码只在 Docker 中验收。
