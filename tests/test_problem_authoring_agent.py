import json
import uuid
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import BackgroundTasks, HTTPException
from pydantic import ValidationError

from backend.ai.providers import BaseAIProvider
from backend.api.admin import (
    CONTENT_PERMISSION_CREATE_OWN_PROBLEMS,
    CONTENT_PERMISSION_MODERATE_DISCUSSIONS,
    CONTENT_PERMISSION_PUBLISH_OWN_PROBLEMS,
    CONTENT_PERMISSION_UPDATE_OWN_PROBLEMS,
    AdminProblemUpdate,
    AdminSolutionGenerateRequest,
    AdminSolutionUpsert,
    AdminTestCaseCreate,
    AdminTestCaseUpdate,
    create_testcase,
    delete_problem,
    delete_solution,
    delete_testcase,
    generate_solution,
    list_solutions,
    list_testcases,
    require_admin,
    revalidate_problem,
    update_problem,
    update_testcase,
    upsert_solution,
)
from backend.api.admin_agent import (
    _dispatch_agent_run,
    _execute_agent_run_background,
    create_agent_run_message,
    create_problem_draft,
    create_problem_import,
    get_problem_draft,
    list_agent_runs,
    list_agent_sessions,
    list_problem_drafts,
    require_problem_draft_read_permission,
    retry_agent_run,
    stream_agent_run_events,
)
from backend.core.config import settings
from backend.core.time import utc_now
from backend.models import (
    AgentRun,
    AgentStep,
    Difficulty,
    Problem,
    ProblemDiscussion,
    ProblemDraft,
    Solution,
    Submission,
    SubmissionResult,
    User,
)
from backend.models import (
    TestCase as OJTestCase,
)
from backend.models import (
    TestCaseResult as CaseResultModel,
)
from backend.schemas.problem_authoring import (
    AgentHumanEvaluationRequest,
    AgentRunMessageRequest,
    AgentRunRetryRequest,
    AuthoredOfficialSolution,
    AuthoredVisualizationStep,
    ProblemAuthoringRequest,
    ProblemDraftUpdate,
    ProblemImportRequest,
)
from backend.services.problem_authoring_agent import (
    AgentRunFailedError,
    ProblemAuthoringAgentService,
    ProblemDraftValidationAdapter,
    authoring_repair_attempts,
    load_json,
    normalize_function_call_args,
)
from backend.services.problem_service import ProblemService


class FakeQuery:
    def __init__(self, items: list[Any]):
        self.items = list(items)

    def filter(self, *criteria):
        for criterion in criteria:
            left = getattr(criterion, "left", None)
            right = getattr(criterion, "right", None)
            field_name = getattr(left, "name", None)
            value = getattr(right, "value", None)
            operator_name = getattr(getattr(criterion, "operator", None), "__name__", "")
            if field_name is None:
                continue
            if operator_name == "eq":
                self.items = [item for item in self.items if str(getattr(item, field_name)) == str(value)]
            elif operator_name == "ne":
                self.items = [item for item in self.items if str(getattr(item, field_name)) != str(value)]
        return self

    def order_by(self, *args):
        if args and "DESC" in str(args[0]).upper():
            self.items = list(reversed(self.items))
        return self

    def first(self):
        return self.items[0] if self.items else None

    def all(self):
        return self.items

    def offset(self, value: int):
        self.items = self.items[value:]
        return self

    def limit(self, value: int):
        self.items = self.items[:value]
        return self


class FakeSession:
    def __init__(self):
        self.data: dict[type, list[Any]] = {
            AgentRun: [],
            AgentStep: [],
            ProblemDraft: [],
            Problem: [],
            OJTestCase: [],
            Solution: [],
        }

    def add(self, item):
        if getattr(item, "created_at", None) is None:
            item.created_at = utc_now()
        if hasattr(item, "updated_at") and getattr(item, "updated_at", None) is None:
            item.updated_at = utc_now()
        self.data.setdefault(type(item), []).append(item)

    def flush(self):
        pass

    def commit(self):
        for items in self.data.values():
            for item in items:
                if hasattr(item, "updated_at"):
                    item.updated_at = utc_now()

    def rollback(self):
        pass

    def expire_all(self):
        pass

    def close(self):
        pass

    def refresh(self, item):
        if hasattr(item, "updated_at"):
            item.updated_at = utc_now()

    def query(self, model):
        return FakeQuery(self.data.setdefault(model, []))

    def delete(self, item):
        items = self.data.setdefault(type(item), [])
        if item in items:
            items.remove(item)


class FakeProvider(BaseAIProvider):
    def __init__(self, raw: str):
        self.raw = raw

    def complete_json(self, system_prompt: str, user_prompt: str) -> str:
        return self.raw


class SequenceProvider(BaseAIProvider):
    def __init__(self, raw_values: list[str]):
        self.raw_values = raw_values
        self.calls: list[tuple[str, str]] = []

    def complete_json(self, system_prompt: str, user_prompt: str) -> str:
        self.calls.append((system_prompt, user_prompt))
        index = min(len(self.calls) - 1, len(self.raw_values) - 1)
        return self.raw_values[index]


class RoleAwareProvider(BaseAIProvider):
    def __init__(self):
        self.roles: list[str] = []

    def complete_json(self, system_prompt: str, user_prompt: str) -> str:
        if "Requirements Planner" in system_prompt:
            self.roles.append("requirements_planner")
            return json.dumps(
                {
                    "summary": "Create a robust echo exercise.",
                    "algorithm_family": "io",
                    "contract_risks": [],
                    "boundary_categories": ["empty whitespace", "long input"],
                    "solution_invariants": ["output equals input"],
                    "visualization_strategy": "show read then write",
                    "author_instructions": ["include at least 30 hidden cases"],
                }
            )
        if "adversarial Test Designer" in system_prompt:
            self.roles.append("test_designer")
            return json.dumps(
                {
                    "score": 95,
                    "strengths": ["broad cases"],
                    "issues": [],
                    "missing_boundary_categories": [],
                    "suggested_repairs": [],
                    "confidence": 0.9,
                }
            )
        if "Solution Critic" in system_prompt:
            self.roles.append("solution_critic")
            return json.dumps(
                {
                    "score": 95,
                    "strengths": ["solution matches contract"],
                    "issues": [],
                    "suggested_repairs": [],
                    "confidence": 0.9,
                }
            )
        if "Quality Evaluator" in system_prompt:
            self.roles.append("quality_evaluator")
            return json.dumps(
                {
                    "overall_score": 95,
                    "decision": "pass",
                    "confidence": 0.9,
                    "dimensions": {
                        "statement_clarity": 95,
                        "sample_consistency": 100,
                        "test_coverage": 95,
                        "solution_correctness": 100,
                        "complexity_consistency": 95,
                        "visualization_fidelity": 90,
                        "safety": 100,
                    },
                    "blocking_issues": [],
                    "suggested_repairs": [],
                    "summary": "Ready for human review.",
                }
            )
        self.roles.append("author")
        return authored_payload(public_count=2, hidden_count=30)


class MalformedCriticProvider(RoleAwareProvider):
    def complete_json(self, system_prompt: str, user_prompt: str) -> str:
        if "adversarial Test Designer" in system_prompt:
            self.roles.append("test_designer")
            return '{"score":"invalid","strengths":[{}]}'
        return super().complete_json(system_prompt, user_prompt)


class EchoExecutor:
    def execute(self, code: str, language: str, input_data: str, time_limit: int = 1000, memory_limit: int = 256):
        return {
            "status": "ac",
            "output": input_data,
            "error_message": None,
            "execute_time": 1,
            "memory_used": 16,
        }


class FailingExecutor:
    def execute(self, code: str, language: str, input_data: str, time_limit: int = 1000, memory_limit: int = 256):
        return {
            "status": "ac",
            "output": "wrong",
            "error_message": None,
            "execute_time": 1,
            "memory_used": 16,
        }


class SecretFailingExecutor:
    def execute(self, code: str, language: str, input_data: str, time_limit: int = 1000, memory_limit: int = 256):
        return {
            "status": "re",
            "output": "SECRET_ACTUAL_OUTPUT",
            "error_message": "SECRET_HIDDEN_INPUT SECRET_EXPECTED_OUTPUT",
            "execute_time": 1,
            "memory_used": 16,
        }


class OnlineLeastSquaresExecutor:
    def execute(self, code: str, language: str, input_data: str, time_limit: int = 1000, memory_limit: int = 256):
        if input_data.lstrip().startswith("["):
            operations = json.loads(input_data)
            output = json.dumps(online_least_squares_outputs(operations), separators=(",", ":"))
        else:
            operations = online_least_squares_operations(input_data)
            output = "\n".join(online_least_squares_outputs(operations))
        return {
            "status": "ac",
            "output": output,
            "error_message": None,
            "execute_time": 1,
            "memory_used": 16,
        }


class ThresholdConnectivityExecutor:
    def execute(self, code: str, language: str, input_data: str, time_limit: int = 1000, memory_limit: int = 256):
        values = list(map(int, input_data.split()))
        n, m, q = values[:3]
        index = 3
        edges: list[tuple[int, int, int]] = []
        for _ in range(m):
            u, v, weight = values[index : index + 3]
            index += 3
            edges.append((weight, u, v))
        queries: list[tuple[int, int, int, int]] = []
        for query_index in range(q):
            u, v, limit = values[index : index + 3]
            index += 3
            queries.append((limit, u, v, query_index))

        parent = list(range(n + 1))
        size = [1] * (n + 1)

        def find(value: int) -> int:
            while parent[value] != value:
                parent[value] = parent[parent[value]]
                value = parent[value]
            return value

        def union(left: int, right: int) -> None:
            root_left = find(left)
            root_right = find(right)
            if root_left == root_right:
                return
            if size[root_left] < size[root_right]:
                root_left, root_right = root_right, root_left
            parent[root_right] = root_left
            size[root_left] += size[root_right]

        sorted_edges = sorted(edges)
        answers = ["NO"] * q
        edge_index = 0
        for limit, u, v, query_index in sorted(queries):
            while edge_index < m and sorted_edges[edge_index][0] <= limit:
                _weight, left, right = sorted_edges[edge_index]
                union(left, right)
                edge_index += 1
            answers[query_index] = "YES" if find(u) == find(v) else "NO"
        return {
            "status": "ac",
            "output": "\n".join(answers),
            "error_message": None,
            "execute_time": 1,
            "memory_used": 16,
        }


def online_least_squares_operations(acm_input: str) -> list[list[Any]]:
    lines = [line.strip() for line in acm_input.strip().splitlines() if line.strip()]
    operations: list[list[Any]] = []
    for line in lines[1:]:
        parts = line.split()
        if parts[0] == "ADD":
            operations.append(["ADD", int(parts[1]), int(parts[2])])
        else:
            operations.append(["QUERY", int(parts[1])])
    return operations


def online_least_squares_outputs(operations: list[list[Any]]) -> list[str]:
    n = 0
    sx = sy = sxx = sxy = 0
    first_x: int | None = None
    same_x = True
    outputs: list[str] = []
    for operation in operations:
        if isinstance(operation, str):
            parts: list[Any] = operation.split()
        else:
            parts = operation
        if parts[0] == "ADD":
            x = int(parts[1])
            y = int(parts[2])
            if n == 0:
                first_x = x
            elif x != first_x:
                same_x = False
            n += 1
            sx += x
            sy += y
            sxx += x * x
            sxy += x * y
        elif n == 0:
            outputs.append("0.000000")
        elif same_x:
            outputs.append(f"{float(sy) / n:.6f}")
        else:
            x0 = int(parts[1])
            numerator = float(n) * sxy - float(sx) * sy
            denominator = float(n) * sxx - float(sx) * sx
            a = numerator / denominator
            b = (float(sy) - a * float(sx)) / n
            outputs.append(f"{a * x0 + b:.6f}")
    return outputs


ONLINE_LEAST_SQUARES_IMPORT_RAW = """在线最小二乘回归
题目描述

你在一家同城物流平台负责“运费估计引擎”。平台记录了大量历史订单，每条订单有两个关键字段：运输距离 x（单位 km）和成交运费 y（单位元）。

系统需要支持两种操作：

ADD x y

表示新增一条历史样本 (x, y)。

QUERY x0

表示基于当前所有样本拟合最小二乘直线，并输出在 x0 处的预测值。

输入描述

第一行包含整数 Q：

1 <= Q <= 2 * 10^5

接下来 Q 行，每行是 ADD x y 或 QUERY x0。

输出描述

对每个 QUERY 操作输出一行预测值，结果必须保留固定 6 位小数。

样例 1
输入
8
ADD 10 35
ADD 20 55
QUERY 15
ADD 30 78
QUERY 25
ADD 25 69
QUERY 40
QUERY 5
输出
45.000000
66.750000
100.285714
23.685714
样例解释

前两条样本加入后，回归直线为 y = 2x + 15，所以 QUERY 15 输出 45.000000。

样例 2
输入
7
ADD 12 30
ADD 12 36
QUERY 12
ADD 12 45
QUERY 100
QUERY -20
QUERY 0
输出
33.000000
37.000000
37.000000
37.000000
样例解释

所有样本的 x 都等于 12，最小二乘解不唯一。根据退化规则，使用常数模型。

题解：在线最小二乘回归
问题拆解

只需要维护 n、Sx、Sy、Sxx、Sxy。ADD 时 O(1) 更新，QUERY 时直接代入闭式公式。

Python 代码
# 智能物流定价引擎 - 在线最小二乘回归

import sys


def main():
    data = sys.stdin.buffer.read().split()
    idx = 0

    q = int(data[idx])
    idx += 1

    n = 0
    Sx = Sy = Sxx = Sxy = 0
    first_x = None
    same_x = True
    out = []

    for _ in range(q):
        op = data[idx]
        idx += 1

        if op == b"ADD":
            x = int(data[idx])
            y = int(data[idx + 1])
            idx += 2

            if n == 0:
                first_x = x
            elif x != first_x:
                same_x = False

            n += 1
            Sx += x
            Sy += y
            Sxx += x * x
            Sxy += x * y

        else:
            x0 = int(data[idx])
            idx += 1

            if n == 0:
                out.append("0.000000")
            elif same_x:
                out.append(f"{float(Sy) / n:.6f}")
            else:
                num = float(n) * Sxy - float(Sx) * Sy
                den = float(n) * Sxx - float(Sx) * Sx
                a = num / den
                b = (float(Sy) - a * float(Sx)) / n
                out.append(f"{a * x0 + b:.6f}")

    sys.stdout.write("\\n".join(out))


main()
"""


THRESHOLD_CONNECTIVITY_IMPORT_RAW = """陨石带通信阈值
题目描述

给定 N 个观测站和 M 条双向航道，第 i 条航道连接 ui 和 vi，稳定阈值为 wi。

现在有 Q 个独立查询，每个查询给出 u、v、limit，询问只使用稳定阈值不超过 limit 的航道时，u 和 v 是否连通。

输入描述

第一行包含三个整数 N M Q。
接下来 M 行，每行三个整数 u v w，表示一条双向航道。
接下来 Q 行，每行三个整数 u v limit，表示一次阈值连通查询。

输出描述

对每个查询输出一行 YES 或 NO。

样例 1
输入
5 6 5
1 2 3
2 3 5
3 4 8
4 5 2
1 5 10
2 5 6
1 3 4
1 3 5
1 5 6
3 5 4
3 4 8
输出
NO
YES
YES
NO
YES
样例解释

将查询按 limit 从小到大处理，边权不超过当前阈值的航道都加入并查集。

样例 2
输入
4 3 4
1 2 100
2 3 1
3 4 1
1 4 1
2 4 1
1 4 100
1 1 0
输出
NO
YES
YES
YES
样例解释

每个查询互相独立；limit 较小时只能使用低阈值航道。

题解

直接对每个查询重新搜索会退化到 O(Q * (N + M))。把所有边按 w 升序排序，把查询按 limit 升序排序，扫描查询时不断把 w <= limit 的边加入并查集。由于查询的 limit 单调增加，每条边最多加入一次，查询只需要判断两个端点的并查集代表是否相同。

时间复杂度：O((M + Q) log M)
空间复杂度：O(N + M + Q)

Python 代码
```python
import sys


class DSU:
    def __init__(self, n):
        self.parent = list(range(n + 1))
        self.size = [1] * (n + 1)

    def find(self, value):
        while self.parent[value] != value:
            self.parent[value] = self.parent[self.parent[value]]
            value = self.parent[value]
        return value

    def union(self, left, right):
        root_left = self.find(left)
        root_right = self.find(right)
        if root_left == root_right:
            return
        if self.size[root_left] < self.size[root_right]:
            root_left, root_right = root_right, root_left
        self.parent[root_right] = root_left
        self.size[root_left] += self.size[root_right]


def main():
    data = list(map(int, sys.stdin.buffer.read().split()))
    if not data:
        return
    n, m, q = data[:3]
    index = 3
    edges = []
    for _ in range(m):
        u, v, weight = data[index:index + 3]
        index += 3
        edges.append((weight, u, v))
    queries = []
    for query_index in range(q):
        u, v, limit = data[index:index + 3]
        index += 3
        queries.append((limit, u, v, query_index))

    edges.sort()
    dsu = DSU(n)
    answers = ["NO"] * q
    edge_index = 0
    for limit, u, v, query_index in sorted(queries):
        while edge_index < m and edges[edge_index][0] <= limit:
            _weight, left, right = edges[edge_index]
            dsu.union(left, right)
            edge_index += 1
        answers[query_index] = "YES" if dsu.find(u) == dsu.find(v) else "NO"
    sys.stdout.write("\\n".join(answers))


main()
```
"""


def authored_payload(public_count: int = 2, hidden_count: int = 6) -> str:
    return json.dumps(
        {
            "title": "Echo Number",
            "slug_candidate": "echo-number",
            "description": "Read one value and print it.",
            "input_format": "One value.",
            "output_format": "The same value.",
            "function_signature": None,
            "difficulty": "easy",
            "tags": ["io"],
            "mode": "acm",
            "time_limit": 1000,
            "memory_limit": 256,
            "hint": "Print what you read.",
            "official_solution_language": "python",
            "official_solution_code": "import sys\nprint(sys.stdin.read().strip())\n",
            "official_solution_explanation": "The solution echoes stdin.",
            "time_complexity": "O(n)",
            "space_complexity": "O(n)",
            "public_sample_testcases": [
                {"input": str(index), "output": str(index), "explanation": "Echo."}
                for index in range(1, public_count + 1)
            ],
            "hidden_testcases": [
                {"input": str(index), "output": str(index), "explanation": "Hidden echo."}
                for index in range(10, 10 + hidden_count)
            ],
            "validation_notes": "Validated by executing the official solution.",
        }
    )


def authored_visualization_payload() -> str:
    payload = json.loads(authored_payload(public_count=1, hidden_count=0))
    payload["visualization"] = {
        "kind": "scan",
        "title": "Echo stdin scan",
        "subtitle": "Read the public input and write it unchanged.",
        "invariant": "The buffered value is always the exact public input read so far.",
        "input": "7",
        "complexity": "O(n) time / O(n) space",
        "steps": [
            {
                "title": "Read public sample",
                "description": "Store the sample input in a buffer.",
                "operation": "buffer = stdin.read()",
                "decision": "The public sample is the only value needed for this toy visualization.",
                "delta": "buffer now contains 7",
                "state": {
                    "array": [{"value": "7", "state": "active"}],
                    "table": {"buffer": "7"},
                },
            },
            {
                "title": "Write unchanged",
                "description": "The answer is the same value.",
                "operation": "stdout.write(buffer)",
                "decision": "No transformation is required for an echo problem.",
                "delta": "output becomes 7",
                "state": {"result": "7"},
            },
        ],
    }
    return json.dumps(payload)


def authored_threshold_connectivity_payload() -> str:
    return json.dumps(
        {
            "title": "Threshold Connectivity Review",
            "slug_candidate": "threshold-connectivity-review",
            "description": "Answer offline graph connectivity queries under an edge-weight threshold.",
            "input_format": "First line N M Q, followed by weighted undirected edges and threshold queries.",
            "output_format": "Print YES or NO for each query.",
            "function_signature": None,
            "difficulty": "hard",
            "tags": ["Graph", "Offline", "DSU"],
            "mode": "acm",
            "time_limit": 2000,
            "memory_limit": 256,
            "hint": "Sort edges and queries by threshold, then maintain connected components with DSU.",
            "official_solution_language": "python",
            "official_solution_code": "import sys\nprint(sys.stdin.read())\n",
            "official_solution_explanation": "Sort all edges by weight and all queries by limit. Sweep queries in ascending limit and union every edge whose weight is now allowed; each answer is a DSU connectivity check.",
            "official_solutions": [
                {
                    "language": "python",
                    "code": "import sys\nprint(sys.stdin.read())\n",
                    "explanation": "Sort all edges by weight and all queries by limit. Sweep queries in ascending limit and union every edge whose weight is now allowed; each answer is a DSU connectivity check.",
                },
                {
                    "language": "cpp",
                    "code": "#include <bits/stdc++.h>\nusing namespace std;\nint main(){return 0;}\n",
                    "explanation": "Use the same offline DSU sweep in C++.",
                },
            ],
            "time_complexity": "O((M + Q) log M)",
            "space_complexity": "O(N + M + Q)",
            "public_sample_testcases": [
                {
                    "input": "5 6 5\n1 2 3\n2 3 5\n3 4 8\n4 5 2\n1 5 10\n2 5 6\n1 3 4\n1 3 5\n1 5 6\n3 5 4\n3 4 8",
                    "output": "NO\nYES\nYES\nNO\nYES",
                    "explanation": "Offline sweep adds edges up to each query threshold.",
                },
                {
                    "input": "4 3 4\n1 2 100\n2 3 1\n3 4 1\n1 4 1\n2 4 1\n1 4 100\n1 1 0",
                    "output": "NO\nYES\nYES\nYES",
                    "explanation": "Connectivity changes as the threshold includes more edges.",
                },
            ],
            "hidden_testcases": [],
            "validation_notes": "Imported statement was rewritten and the DSU solution was selected for the stated constraints.",
        }
    )


def authored_both_payload() -> str:
    return json.dumps(
        {
            "title": "Echo Value",
            "slug_candidate": "echo-value",
            "description": "Return the given value in both function and ACM practice modes.",
            "input_format": "One JSON value.",
            "output_format": "The returned value.",
            "function_signature": "def echo_value(value: int) -> int:",
            "difficulty": "easy",
            "tags": ["io"],
            "mode": "both",
            "time_limit": 1000,
            "memory_limit": 256,
            "hint": "Return the input value.",
            "official_solution_language": "python",
            "official_solution_code": "def echo_value(value: int) -> int:\n    return value\n",
            "official_solution_explanation": "The solution returns the argument unchanged.",
            "time_complexity": "O(1)",
            "space_complexity": "O(1)",
            "public_sample_testcases": [
                {"input": "7", "output": "7", "explanation": "Echo the value."},
            ],
            "hidden_testcases": [],
            "validation_notes": "Both modes share the same expected answer.",
        }
    )


def authored_function_payload() -> str:
    payload = json.loads(authored_both_payload())
    payload["mode"] = "function"
    payload["input_format"] = "Function mode receives one integer value."
    payload["output_format"] = "Function mode returns the same integer value."
    return json.dumps(payload)


def authored_multilanguage_payload() -> str:
    payload = json.loads(authored_payload(public_count=1, hidden_count=0))
    payload["official_solutions"] = [
        {
            "language": "python",
            "code": "import sys\nprint(sys.stdin.read().strip())\n",
            "explanation": "Echo stdin in Python.",
        },
        {
            "language": "cpp",
            "code": "#include <bits/stdc++.h>\nusing namespace std;\nint main(){string s; getline(cin,s); cout<<s<<'\\n';}\n",
            "explanation": "Echo stdin in C++.",
        },
        {
            "language": "java",
            "code": "import java.util.*; class Solution { public static void main(String[] args){ Scanner sc = new Scanner(System.in); if(sc.hasNextLine()) System.out.println(sc.nextLine()); }}",
            "explanation": "Echo stdin in Java.",
        },
    ]
    return json.dumps(payload)


def request_payload() -> ProblemAuthoringRequest:
    return ProblemAuthoringRequest(
        topic="echo number",
        difficulty="easy",
        tags=["io"],
        mode="acm",
        target_language="python",
        locale="en",
        model_profile="default",
    )


def import_payload(raw_material: str | None = None) -> ProblemImportRequest:
    return ProblemImportRequest(
        raw_material=raw_material
        or "External source says: read one integer n and return n. Example input 7 has output 7.",
        source_url="https://example.com/problem",
        difficulty="easy",
        tags=["io"],
        mode="acm",
        target_language="python",
        locale="en",
        model_profile="default",
        import_notes="Rewrite the statement and keep the echo behavior.",
    )


def multilanguage_request_payload() -> ProblemAuthoringRequest:
    return ProblemAuthoringRequest(
        topic="echo number",
        difficulty="easy",
        tags=["io"],
        mode="acm",
        target_language="python",
        target_languages=["python", "cpp", "java"],
        locale="en",
        model_profile="default",
    )


def admin_user() -> User:
    return User(id=uuid.uuid4(), username="admin", email="admin@example.com", password_hash="x", role="admin")


def content_admin_user(username: str = "content-admin", permissions: list[str] | None = None) -> User:
    content_permissions = permissions if permissions is not None else [
        CONTENT_PERMISSION_CREATE_OWN_PROBLEMS,
        CONTENT_PERMISSION_UPDATE_OWN_PROBLEMS,
        CONTENT_PERMISSION_PUBLISH_OWN_PROBLEMS,
    ]
    return User(
        id=uuid.uuid4(),
        username=username,
        email=f"{username}@example.com",
        password_hash="x",
        role="content_admin",
        content_admin_permissions=content_permissions,
    )


def test_require_admin_rejects_non_admin_user():
    user = User(id=uuid.uuid4(), username="user", email="user@example.com", password_hash="x", role="user")

    with pytest.raises(HTTPException) as exc_info:
        require_admin(user)

    assert exc_info.value.status_code == 403


def test_problem_draft_read_permission_accepts_create_update_or_publish_content_admin():
    create_only = content_admin_user("creator", [CONTENT_PERMISSION_CREATE_OWN_PROBLEMS])
    update_only = content_admin_user("editor", [CONTENT_PERMISSION_UPDATE_OWN_PROBLEMS])
    publish_only = content_admin_user("publisher", [CONTENT_PERMISSION_PUBLISH_OWN_PROBLEMS])
    discussion_only = content_admin_user("moderator", [CONTENT_PERMISSION_MODERATE_DISCUSSIONS])

    assert require_problem_draft_read_permission(create_only) is create_only
    assert require_problem_draft_read_permission(update_only) is update_only
    assert require_problem_draft_read_permission(publish_only) is publish_only
    with pytest.raises(HTTPException) as exc_info:
        require_problem_draft_read_permission(discussion_only)

    assert exc_info.value.status_code == 403


def test_admin_testcase_order_rejects_zero():
    with pytest.raises(ValidationError):
        AdminTestCaseCreate(input="1", output="1", order=0)

    with pytest.raises(ValidationError):
        AdminTestCaseUpdate(order=0)


def test_ai_disabled_endpoint_returns_503_and_does_not_create_problem(monkeypatch):
    monkeypatch.setattr(settings, "AI_PROVIDER", "disabled")
    db = FakeSession()

    with pytest.raises(HTTPException) as exc_info:
        create_problem_draft(request_payload(), db, admin_user())

    assert exc_info.value.status_code == 503
    assert db.data[Problem] == []
    assert db.data[AgentRun][0].status == "failed"


def test_create_draft_saves_draft_run_and_steps():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, run = service.create_draft(request_payload(), admin_user())

    assert draft.status == "validated"
    assert run.status == "succeeded"
    assert len(db.data[ProblemDraft]) == 1
    assert len(db.data[AgentRun]) == 1
    assert {step.step_type for step in db.data[AgentStep]} >= {"plan", "model_call", "validation", "persistence"}


def test_agent_dispatch_uses_durable_queue_when_enabled(monkeypatch):
    queued: list[tuple[str, str]] = []
    monkeypatch.setattr(settings, "AI_AGENT_ASYNC", True)
    monkeypatch.setattr(
        "backend.api.admin_agent.agent_queue_service.push_task",
        lambda run_id, user_id: queued.append((run_id, user_id)),
    )
    background = BackgroundTasks()
    run = SimpleNamespace(id="run-1")
    user = SimpleNamespace(id="user-1")

    _dispatch_agent_run(background, run, user)

    assert queued == [("run-1", "user-1")]
    assert background.tasks == []


def test_human_evaluation_is_persisted_as_trace_step():
    db = FakeSession()
    user = admin_user()
    run = AgentRun(
        id=uuid.uuid4(),
        run_type="problem_authoring",
        status="succeeded",
        input_json="{}",
        output_json="{}",
        model_profile="default",
        locale="zh",
        created_by=user.id,
        finished_at=utc_now(),
    )
    db.add(run)
    db.add(
        AgentStep(
            id=uuid.uuid4(),
            run_id=run.id,
            step_index=1,
            step_type="quality_gate",
            tool_name="hybrid_quality_gate",
            input_json="{}",
            output_json=json.dumps({"score": 88, "passed": True}),
            status="succeeded",
        )
    )
    service = ProblemAuthoringAgentService(db, provider=FakeProvider("{}"))

    step = service.record_human_evaluation(
        str(run.id),
        AgentHumanEvaluationRequest(score=90, decision="agree", comments="Looks correct."),
        user,
    )

    assert step.step_type == "human_evaluation"
    assert step.tool_name == "admin_reviewer"
    assert load_json(step.input_json, {})["automated_quality_score"] == 88
    assert load_json(step.output_json, {})["decision"] == "agree"


def test_multi_agent_authoring_records_independent_roles_and_quality_gate():
    db = FakeSession()
    provider = RoleAwareProvider()
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
        multi_agent_enabled=True,
    )

    draft, run = service.create_draft(request_payload(), admin_user())

    assert draft.status == "validated"
    assert run.status == "succeeded"
    assert provider.roles == [
        "requirements_planner",
        "author",
        "test_designer",
        "solution_critic",
        "quality_evaluator",
    ]
    report = load_json(draft.validation_report_json, {})
    assert report["quality_evaluation"]["decision"] == "pass"
    assert report["workflow"]["version"] == "multi-agent-v1"
    assert {step.tool_name for step in db.data[AgentStep]} >= {
        "requirements_planner",
        "author_agent",
        "test_designer",
        "solution_critic",
        "quality_evaluator",
        "hybrid_quality_gate",
    }


def test_malformed_critic_report_uses_neutral_fallback_without_crashing_run():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=MalformedCriticProvider(),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
        multi_agent_enabled=True,
    )

    draft, run = service.create_draft(request_payload(), admin_user())

    assert draft.status == "validated"
    assert run.status == "succeeded"
    test_designer_step = next(
        step for step in db.data[AgentStep] if step.tool_name == "test_designer"
    )
    assert test_designer_step.status == "failed"
    assert load_json(test_designer_step.output_json, {})["fallback_used"] is True


def test_import_draft_saves_source_metadata_and_uses_import_prompt():
    db = FakeSession()
    provider = SequenceProvider([authored_payload(public_count=1, hidden_count=0)])
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, run = service.create_import_draft(import_payload(), admin_user())

    assert draft.status == "validated"
    assert run.run_type == "problem_import"
    metadata = load_json(draft.source_metadata_json, {})
    assert metadata["kind"] == "imported"
    assert metadata["source_url"] == "https://example.com/problem"
    assert metadata["rewrite_policy"] == "rewrite"
    assert "External source says" in metadata["raw_material"]
    assert {step.step_type for step in db.data[AgentStep]} >= {"plan", "extract_rewrite", "validation", "persistence"}

    system_prompt, user_prompt = provider.calls[0]
    prompt = json.loads(user_prompt)
    assert "Problem Import Agent" in system_prompt
    assert prompt["input"]["raw_material"] == metadata["raw_material"]
    assert any("do not copy" in requirement.lower() for requirement in prompt["hard_requirements"])
    assert any("potentially inaccurate" in requirement.lower() for requirement in prompt["hard_requirements"])
    assert any("efficient official solution" in requirement.lower() for requirement in prompt["hard_requirements"])
    assert any("visualization" in requirement.lower() for requirement in prompt["hard_requirements"])
    assert any("renderable state" in requirement.lower() for requirement in prompt["hard_requirements"])
    schema_text = json.dumps(prompt["required_json_schema"])
    assert "bitRows" in schema_text
    assert "topo" in schema_text
    assert any("LightningArena" in requirement for requirement in prompt["hard_requirements"])


def test_structured_import_preflight_uses_model_for_final_rewrite():
    raw = """整数回显
题目描述

读入一个整数 n，输出 n。

样例 1
输入
7
输出
7
样例解释

输出输入值。

题解

直接输出读入内容。

Python 代码
```python
import sys
sys.stdout.write(sys.stdin.read().strip())
```
"""
    db = FakeSession()
    provider = SequenceProvider([authored_payload(public_count=1, hidden_count=0)])
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, run = service.create_import_draft(
        ProblemImportRequest(
            raw_material=raw,
            difficulty="easy",
            tags=["Implementation"],
            mode="acm",
            target_language="python",
            locale="zh",
            model_profile="deepseek-pro",
        ),
        admin_user(),
    )

    assert len(provider.calls) == 1
    assert draft.title == "Echo Number"
    assert draft.status == "validated"
    assert run.status == "succeeded"
    assert run.run_type == "problem_import"
    metadata = load_json(draft.source_metadata_json, {})
    assert metadata["structured_import_preflight"]["validation"]["passed"] is True
    fallback_steps = [step for step in db.data[AgentStep] if step.step_type == "fallback"]
    assert len(fallback_steps) == 1
    fallback_output = load_json(fallback_steps[0].output_json, {})
    assert fallback_output["reason"] == "model_rewrite_required"
    assert fallback_output["preflight_validation"]["passed"] is True
    _system_prompt, user_prompt = provider.calls[0]
    prompt = json.loads(user_prompt)
    assert "Structured preflight summary" in prompt["input"]["import_notes"]


def test_import_with_unstructured_sample_format_uses_model():
    raw = """整数回显
题目描述

读入一个整数 n，输出 n。

示例：
输入是 7，输出是 7。

Python 代码
```python
import sys
sys.stdout.write(sys.stdin.read().strip())
```
"""
    db = FakeSession()
    provider = SequenceProvider([authored_payload(public_count=1, hidden_count=0)])
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, run = service.create_import_draft(
        ProblemImportRequest(
            raw_material=raw,
            difficulty="easy",
            tags=["Implementation"],
            mode="acm",
            target_language="python",
            locale="zh",
            model_profile="deepseek-pro",
        ),
        admin_user(),
    )

    assert len(provider.calls) == 1
    assert draft.title == "Echo Number"
    assert draft.status == "validated"
    assert run.status == "succeeded"
    assert "fallback" not in {step.step_type for step in db.data[AgentStep]}


def test_structured_import_validation_failure_falls_back_to_model():
    raw = """整数回显
题目描述

读入一个整数 n，输出 n。

样例 1
输入
7
输出
8
样例解释

这里的样例输出被原材料写错了。

题解

直接输出读入内容。

Python 代码
```python
import sys
sys.stdout.write(sys.stdin.read().strip())
```
"""
    db = FakeSession()
    provider = SequenceProvider([authored_payload(public_count=1, hidden_count=0)])
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, run = service.create_import_draft(
        ProblemImportRequest(
            raw_material=raw,
            difficulty="easy",
            tags=["Implementation"],
            mode="acm",
            target_language="python",
            locale="zh",
            model_profile="deepseek-pro",
        ),
        admin_user(),
    )

    assert len(provider.calls) == 1
    assert draft.title == "Echo Number"
    assert draft.status == "validated"
    assert run.status == "succeeded"
    assert len(db.data[ProblemDraft]) == 1
    fallback_steps = [step for step in db.data[AgentStep] if step.step_type == "fallback"]
    assert len(fallback_steps) == 1
    fallback_output = load_json(fallback_steps[0].output_json, {})
    assert fallback_output["reason"] == "model_rewrite_required"
    assert fallback_output["preflight_validation"]["passed"] is False


def test_structured_import_handles_unseen_hard_offline_dsu_problem():
    db = FakeSession()
    provider = SequenceProvider([authored_threshold_connectivity_payload()])
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(ThresholdConnectivityExecutor()),
    )

    draft, run = service.create_import_draft(
        ProblemImportRequest(
            raw_material=THRESHOLD_CONNECTIVITY_IMPORT_RAW,
            difficulty="hard",
            tags=["Graph", "Offline", "DSU"],
            mode="acm",
            target_language="python",
            target_languages=["python", "cpp"],
            locale="zh",
            model_profile="deepseek-pro",
        ),
        admin_user(),
    )

    assert len(provider.calls) == 1
    assert draft.title == "Threshold Connectivity Review"
    assert draft.status == "validated"
    assert run.status == "succeeded"
    assert draft.time_complexity == "O((M + Q) log M)"
    assert draft.space_complexity == "O(N + M + Q)"
    assert "DSU" in draft.official_solution_explanation
    assert load_json(draft.target_languages_json, []) == ["python", "cpp"]
    assert load_json(draft.validation_report_json, {})["passed"] is True
    testcases = load_json(draft.testcases_json, [])
    assert len(testcases) == 2
    assert testcases[0]["output"] == "NO\nYES\nYES\nNO\nYES"
    assert testcases[1]["output"] == "NO\nYES\nYES\nYES"
    metadata = load_json(draft.source_metadata_json, {})
    assert metadata["structured_import_preflight"]["validation"]["passed"] is True


@pytest.mark.parametrize("mode", ["function", "both"])
def test_import_non_acm_modes_use_model_instead_of_problem_specific_template(mode):
    db = FakeSession()
    provider = SequenceProvider([authored_both_payload()])
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, run = service.create_import_draft(
        ProblemImportRequest(
            raw_material=ONLINE_LEAST_SQUARES_IMPORT_RAW,
            difficulty="medium",
            tags=["Implementation"],
            mode=mode,
            target_language="python",
            locale="zh",
            model_profile="deepseek-pro",
        ),
        admin_user(),
    )

    assert len(provider.calls) == 1
    assert draft.title == "Echo Value"
    assert draft.function_signature == "def echo_value(value: int) -> int:"
    assert draft.status == "validated"
    assert run.status == "succeeded"
    assert load_json(draft.validation_report_json, {})["passed"] is True


def test_import_raw_material_stays_out_of_public_problem_response():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload(public_count=1, hidden_count=0)),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    user = admin_user()

    draft, _run = service.create_import_draft(import_payload(), user)
    approved = service.approve_draft(str(draft.id), user)
    published = db.data[Problem][0]
    published.total_submissions = 0
    published.accepted_submissions = 0
    problem = ProblemService(db).get_problem_by_id(str(approved.approved_problem_id))

    assert problem is not None
    response = problem.model_dump()
    assert "source_metadata" not in response
    assert "source_metadata_json" not in response
    assert "External source says" not in json.dumps(response)


def test_create_problem_import_endpoint_returns_draft_response(monkeypatch):
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload(public_count=1, hidden_count=0)),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    class FakeImportService:
        def __init__(self, _db):
            pass

        def create_import_draft(self, payload, current_user):
            return service.create_import_draft(payload, current_user)

    monkeypatch.setattr("backend.api.admin_agent.ProblemAuthoringAgentService", FakeImportService)

    response = create_problem_import(import_payload(), db, admin_user())

    assert response.status == "validated"
    assert response.draft_id == str(db.data[ProblemDraft][0].id)
    assert db.data[AgentRun][0].run_type == "problem_import"


def test_create_problem_import_http_path_queues_running_run(monkeypatch):
    db = FakeSession()
    user = admin_user()

    class FakeImportService:
        def __init__(self, db):
            self.db = db

        def enqueue_draft_run(self, payload, current_user, run_type):
            run = AgentRun(
                id=uuid.uuid4(),
                run_type=run_type,
                status="running",
                input_json=json.dumps(payload.model_dump()),
                output_json=json.dumps({"agent_session_id": "session-1"}),
                model_profile=payload.model_profile,
                locale=payload.locale,
                created_by=current_user.id,
            )
            self.db.add(run)
            self.db.commit()
            return run

    monkeypatch.setattr("backend.api.admin_agent.ProblemAuthoringAgentService", FakeImportService)

    background_tasks = BackgroundTasks()
    response = create_problem_import(import_payload(), db, user, background_tasks)

    assert response.status == "running"
    assert response.draft_id is None
    assert response.run_id == str(db.data[AgentRun][0].id)
    assert response.session_id == "session-1"
    assert len(background_tasks.tasks) == 1


def test_agent_background_run_marks_invalid_payload_failed(monkeypatch):
    db = FakeSession()
    user = admin_user()
    run = AgentRun(
        id=uuid.uuid4(),
        run_type="problem_import",
        status="running",
        input_json=json.dumps({"agent_session_id": "session-1"}),
        output_json=json.dumps({"agent_session_id": "session-1"}),
        model_profile="default",
        locale="zh",
        created_by=user.id,
    )
    db.add(user)
    db.add(run)
    monkeypatch.setattr("backend.api.admin_agent.SessionLocal", lambda: db)

    _execute_agent_run_background(str(run.id), str(user.id))

    assert run.status == "failed"
    assert run.finished_at is not None
    assert "raw_material" in str(run.error_message)


def test_agent_background_validation_error_does_not_echo_raw_input(monkeypatch):
    db = FakeSession()
    user = admin_user()
    run = AgentRun(
        id=uuid.uuid4(),
        run_type="problem_import",
        status="running",
        input_json=json.dumps(
            {
                "agent_session_id": "session-1",
                "raw_material": "SECRET_SHORT_RAW",
                "difficulty": "easy",
                "tags": [],
                "mode": "acm",
                "target_language": "python",
                "locale": "zh",
                "model_profile": "default",
            }
        ),
        output_json=json.dumps({"agent_session_id": "session-1"}),
        model_profile="default",
        locale="zh",
        created_by=user.id,
    )
    db.add(user)
    db.add(run)
    monkeypatch.setattr("backend.api.admin_agent.SessionLocal", lambda: db)

    _execute_agent_run_background(str(run.id), str(user.id))

    assert run.status == "failed"
    assert "raw_material" in str(run.error_message)
    assert "string_too_short" in str(run.error_message)
    assert "SECRET_SHORT_RAW" not in str(run.error_message)


def test_create_problem_import_failure_returns_run_id(monkeypatch):
    class FakeImportService:
        def __init__(self, _db):
            pass

        def create_import_draft(self, _payload, _current_user):
            raise AgentRunFailedError(
                "AI provider returned JSON without a problem draft object. Top-level keys: none",
                "run-1",
            )

    monkeypatch.setattr("backend.api.admin_agent.ProblemAuthoringAgentService", FakeImportService)

    with pytest.raises(HTTPException) as exc_info:
        create_problem_import(import_payload(), FakeSession(), admin_user())

    assert exc_info.value.status_code == 400
    assert exc_info.value.detail == {
        "message": "AI provider returned JSON without a problem draft object. Top-level keys: none",
        "run_id": "run-1",
    }


def test_list_agent_runs_includes_failed_run_without_draft():
    db = FakeSession()
    user = admin_user()
    run = AgentRun(
        id=uuid.uuid4(),
        run_type="problem_import",
        status="failed",
        input_json=json.dumps({"raw_material_length": 120}),
        output_json="{}",
        error_message="AI provider returned JSON without a problem draft object. Top-level keys: none",
        model_profile="default",
        locale="zh",
        created_by=user.id,
        finished_at=utc_now(),
    )
    db.add(run)
    db.add(
        AgentStep(
            id=uuid.uuid4(),
            run_id=run.id,
            step_index=1,
            step_type="validation",
            tool_name="pydantic",
            input_json=json.dumps({"attempt": 1, "case_count": 0}),
            output_json=json.dumps({"passed": False, "summary": "schema_validation_failed"}),
            status="failed",
            error_message="AI provider returned JSON without a problem draft object. Top-level keys: none",
        )
    )

    response = list_agent_runs(
        run_type="problem_import",
        status_filter="failed",
        page=1,
        page_size=20,
        db=db,
        current_user=user,
    )

    assert len(response) == 1
    assert response[0].id == str(run.id)
    assert response[0].draft_id is None
    assert response[0].status == "failed"
    assert response[0].steps[0].input["attempt"] == 1


def test_agent_run_response_sanitizes_trace_payloads():
    db = FakeSession()
    user = admin_user()
    raw_material = "SECRET_RAW_IMPORTED_STATEMENT with private source details"
    run = AgentRun(
        id=uuid.uuid4(),
        run_type="problem_import",
        status="failed",
        input_json=json.dumps(
            {
                "agent_session_id": "session-1",
                "topic": "Visible topic",
                "raw_material": raw_material,
                "official_solution_code": "SECRET_OFFICIAL_CODE",
            }
        ),
        output_json=json.dumps(
            {
                "agent_session_id": "session-1",
                "validation": {
                    "passed": False,
                    "summary": "validation_failed",
                    "checks": [{"name": "official_solution", "passed": False}],
                    "case_results": [{"hidden": True, "error_message": "SECRET_HIDDEN_FAILURE"}],
                    "case_summary": {"failed_hidden": 1},
                    "public_sample_count": 1,
                    "hidden_testcase_count": 1,
                },
            }
        ),
        error_message="Draft validation failed",
        model_profile="default",
        locale="zh",
        created_by=user.id,
        finished_at=utc_now(),
    )
    db.add(run)
    db.add(
        AgentStep(
            id=uuid.uuid4(),
            run_id=run.id,
            step_index=1,
            step_type="validation",
            tool_name="validator",
            input_json=json.dumps(
                {
                    "attempt": 1,
                    "hidden_testcases": [{"input": "SECRET_HIDDEN_INPUT", "output": "SECRET_HIDDEN_OUTPUT"}],
                    "current_code": "SECRET_CURRENT_CODE",
                }
            ),
            output_json=json.dumps(
                {
                    "passed": False,
                    "case_results": [{"hidden": True, "error_message": "SECRET_DIRECT_CASE_RESULT"}],
                    "code_length": 123,
                    "completion_tokens": 456,
                    "access_tokens": ["SECRET_ACCESS_TOKEN"],
                    "official_solutions": [{"code": "SECRET_OUTPUT_CODE"}],
                    "testcases": [{"input": "SECRET_DIRECT_TESTCASE_INPUT", "output": "SECRET_DIRECT_TESTCASE_OUTPUT"}],
                }
            ),
            status="failed",
        )
    )

    response = list_agent_runs(
        run_type="problem_import",
        status_filter="failed",
        page=1,
        page_size=20,
        db=db,
        current_user=user,
    )

    payload = response[0].model_dump()
    serialized = json.dumps(payload, ensure_ascii=False)
    assert payload["input"]["topic"] == "Visible topic"
    assert payload["input"]["raw_material_length"] == len(raw_material)
    assert "raw_material" not in payload["input"]
    assert payload["output"]["validation"]["failed_checks"] == ["official_solution"]
    assert "case_results" not in payload["output"]["validation"]
    assert payload["steps"][0]["output"]["code_length"] == 123
    assert payload["steps"][0]["output"]["completion_tokens"] == 456
    assert "SECRET_RAW_IMPORTED_STATEMENT" not in serialized
    assert "SECRET_OFFICIAL_CODE" not in serialized
    assert "SECRET_HIDDEN_FAILURE" not in serialized
    assert "SECRET_HIDDEN_INPUT" not in serialized
    assert "SECRET_HIDDEN_OUTPUT" not in serialized
    assert "SECRET_DIRECT_CASE_RESULT" not in serialized
    assert "SECRET_DIRECT_TESTCASE_INPUT" not in serialized
    assert "SECRET_DIRECT_TESTCASE_OUTPUT" not in serialized
    assert "SECRET_CURRENT_CODE" not in serialized
    assert "SECRET_OUTPUT_CODE" not in serialized
    assert "SECRET_ACCESS_TOKEN" not in serialized


def test_agent_session_messages_do_not_echo_raw_material_title():
    db = FakeSession()
    user = admin_user()
    raw_material = "SECRET_RAW_IMPORTED_STATEMENT first line\nProblem statement follows."
    db.add(
        AgentRun(
            id=uuid.uuid4(),
            run_type="problem_import",
            status="failed",
            input_json=json.dumps({"raw_material": raw_material, "mode": "acm"}),
            output_json=json.dumps({}),
            error_message="Draft validation failed",
            model_profile="default",
            locale="zh",
            created_by=user.id,
            finished_at=utc_now(),
        )
    )

    sessions = list_agent_sessions(
        run_type=None,
        status_filter=None,
        page=1,
        page_size=20,
        db=db,
        current_user=user,
    )

    assert len(sessions) == 1
    assert sessions[0].title == "导入题目会话"
    assert sessions[0].messages[0].message == f"导入原始材料（{len(raw_material)} 字）"
    serialized = json.dumps([session.model_dump() for session in sessions], ensure_ascii=False)
    assert "SECRET_RAW_IMPORTED_STATEMENT" not in serialized
    assert "Problem statement follows" not in serialized


def test_problem_draft_responses_do_not_expose_raw_source_material():
    db = FakeSession()
    user = admin_user()
    draft = ProblemDraft(
        id=uuid.uuid4(),
        title="Imported Secret",
        slug="imported-secret",
        description="Visible rewritten statement.",
        difficulty="easy",
        tags=json.dumps(["io"]),
        mode="acm",
        target_languages_json=json.dumps(["python"]),
        input_format="stdin",
        output_format="stdout",
        time_limit=1000,
        memory_limit=256,
        official_solution_language="python",
        official_solution_code="print(input())",
        official_solution_explanation="Echo.",
        official_solutions_json=json.dumps([{"language": "python", "code": "print(input())", "explanation": "Echo."}]),
        time_complexity="O(n)",
        space_complexity="O(1)",
        testcases_json=json.dumps([{"input": "1", "output": "1", "is_hidden": False, "is_sample": True, "order": 1}]),
        validation_report_json=json.dumps({"passed": True, "summary": "ok"}),
        source_metadata_json=json.dumps(
            {
                "kind": "imported",
                "source_url": "https://example.com/problem",
                "raw_material": "SECRET_RAW_IMPORTED_STATEMENT",
                "raw_material_length": 29,
                "import_notes": "Rewrite safely.",
            }
        ),
        status="validated",
        created_by=user.id,
    )
    db.add(draft)

    listed = list_problem_drafts(None, None, 1, 10, db, user)
    detail = get_problem_draft(str(draft.id), db, user)

    serialized = json.dumps([item.model_dump() for item in listed] + [detail.model_dump()], ensure_ascii=False)
    assert listed[0].source_metadata["raw_material_length"] == 29
    assert detail.source_metadata["source_url"] == "https://example.com/problem"
    assert "raw_material" not in listed[0].source_metadata
    assert "raw_material" not in detail.source_metadata
    assert "SECRET_RAW_IMPORTED_STATEMENT" not in serialized


def test_agent_run_follow_up_context_redacts_sensitive_run_input():
    db = FakeSession()
    user = admin_user()
    provider = SequenceProvider([json.dumps({"message": "Use the safe summary.", "suggested_actions": []})])
    run = AgentRun(
        id=uuid.uuid4(),
        run_type="problem_import",
        status="failed",
        input_json=json.dumps(
            {
                "raw_material": "SECRET_RAW_IMPORTED_STATEMENT",
                "mode": "acm",
                "testcases": [{"input": "SECRET_TESTCASE_INPUT", "output": "SECRET_TESTCASE_OUTPUT"}],
                "case_results": [{"error_message": "SECRET_CASE_RESULT"}],
                "official_solution_code": "SECRET_OFFICIAL_CODE",
                "current_code": "SECRET_CURRENT_CODE",
                "api_token": "SECRET_TOKEN",
                "api_tokens": ["SECRET_TOKEN_LIST"],
                "completion_tokens": 12,
                "metadata": {
                    "prompt": "SECRET_NESTED_PROMPT",
                    "items": [
                        {
                            "solution_code": "SECRET_NESTED_CODE",
                            "testcases_json": '[{"input":"SECRET_NESTED_CASE"}]',
                        }
                    ],
                },
            }
        ),
        output_json=json.dumps({}),
        error_message="failed",
        model_profile="default",
        locale="zh",
        created_by=user.id,
        finished_at=utc_now(),
    )
    db.add(run)
    service = ProblemAuthoringAgentService(db, provider=provider)

    service.chat_about_run(str(run.id), "What happened?", "default", "zh", user)

    _system_prompt, user_prompt = provider.calls[0]
    serialized = json.dumps(json.loads(user_prompt), ensure_ascii=False)
    assert "raw_material_length" in serialized
    assert "SECRET_RAW_IMPORTED_STATEMENT" not in serialized
    assert "SECRET_TESTCASE_INPUT" not in serialized
    assert "SECRET_TESTCASE_OUTPUT" not in serialized
    assert "SECRET_CASE_RESULT" not in serialized
    assert "SECRET_OFFICIAL_CODE" not in serialized
    assert "SECRET_CURRENT_CODE" not in serialized
    assert "SECRET_TOKEN" not in serialized
    assert "SECRET_TOKEN_LIST" not in serialized
    assert '"completion_tokens": 12' in serialized
    assert "SECRET_NESTED_PROMPT" not in serialized
    assert "SECRET_NESTED_CODE" not in serialized
    assert "SECRET_NESTED_CASE" not in serialized


def test_agent_run_follow_up_messages_are_not_persisted_verbatim():
    db = FakeSession()
    user = admin_user()
    provider = SequenceProvider([json.dumps({"message": "SECRET_MODEL_REPLY", "suggested_actions": ["retry"]})])
    run = AgentRun(
        id=uuid.uuid4(),
        run_type="problem_import",
        status="failed",
        input_json=json.dumps({"agent_session_id": "session-1", "raw_material_length": 120}),
        output_json=json.dumps({"agent_session_id": "session-1"}),
        error_message="failed",
        model_profile="default",
        locale="zh",
        created_by=user.id,
        finished_at=utc_now(),
    )
    db.add(run)
    service = ProblemAuthoringAgentService(db, provider=provider)

    answer, suggested_actions, _step = service.chat_about_run(
        str(run.id),
        "SECRET_ADMIN_MESSAGE",
        "default",
        "zh",
        user,
    )
    sessions = list_agent_sessions(None, None, 1, 20, db, user)

    serialized = json.dumps([session.model_dump() for session in sessions], ensure_ascii=False)
    assert answer == "SECRET_MODEL_REPLY"
    assert suggested_actions == ["retry"]
    assert "SECRET_ADMIN_MESSAGE" not in serialized
    assert "SECRET_MODEL_REPLY" not in serialized
    assert "管理员发送了一条追问" in serialized
    assert "Agent 回复了一条消息" in serialized


@pytest.mark.asyncio
async def test_agent_run_events_streams_snapshot_and_terminal_status(monkeypatch):
    db = FakeSession()
    user = admin_user()
    run = AgentRun(
        id=uuid.uuid4(),
        run_type="problem_import",
        status="succeeded",
        input_json=json.dumps({"raw_material_length": 120}),
        output_json=json.dumps({"agent_session_id": "session-1"}),
        model_profile="deepseek-pro",
        locale="zh",
        created_by=user.id,
        finished_at=utc_now(),
    )
    db.add(run)
    db.add(
        AgentStep(
            id=uuid.uuid4(),
            run_id=run.id,
            step_index=1,
            step_type="validation",
            tool_name="validator",
            input_json=json.dumps({"attempt": 1}),
            output_json=json.dumps({"passed": True}),
            status="succeeded",
        )
    )

    class FakeRequest:
        async def is_disconnected(self):
            return False

    monkeypatch.setattr("backend.api.admin_agent.SessionLocal", lambda: db)

    response = await stream_agent_run_events(str(run.id), FakeRequest(), last_event_id=None, db=db, current_user=user)
    chunks = []
    async for chunk in response.body_iterator:
        chunks.append(chunk.decode() if isinstance(chunk, bytes) else chunk)
    body = "".join(chunks)

    assert "event: snapshot" in body
    assert "event: step" in body
    assert "event: run_status" in body
    assert '"status": "succeeded"' in body


def test_agent_run_follow_up_rejects_non_owner_content_admin():
    db = FakeSession()
    owner = content_admin_user("owner")
    intruder = content_admin_user("intruder")
    run = AgentRun(
        id=uuid.uuid4(),
        run_type="problem_import",
        status="failed",
        input_json=json.dumps({"raw_material": "Private imported statement.", "mode": "acm"}),
        output_json="{}",
        error_message="failed",
        model_profile="default",
        locale="zh",
        created_by=owner.id,
        finished_at=utc_now(),
    )
    db.add(run)

    with pytest.raises(HTTPException) as exc_info:
        create_agent_run_message(
            str(run.id),
            AgentRunMessageRequest(message="What happened?", locale="zh", model_profile="default"),
            db,
            intruder,
        )

    assert exc_info.value.status_code == 403
    assert db.data[AgentStep] == []


def test_agent_run_retry_rejects_non_owner_content_admin():
    db = FakeSession()
    owner = content_admin_user("owner")
    intruder = content_admin_user("intruder")
    parent = AgentRun(
        id=uuid.uuid4(),
        run_type="problem_authoring",
        status="failed",
        input_json=json.dumps(request_payload().model_dump()),
        output_json="{}",
        error_message="failed",
        model_profile="default",
        locale="en",
        created_by=owner.id,
        finished_at=utc_now(),
    )
    db.add(parent)

    with pytest.raises(HTTPException) as exc_info:
        retry_agent_run(
            str(parent.id),
            AgentRunRetryRequest(message="Retry with clearer samples.", locale="en", model_profile="default"),
            db,
            intruder,
        )

    assert exc_info.value.status_code == 403
    assert len(db.data[AgentRun]) == 1


def test_agent_sessions_group_retry_runs_for_same_import():
    db = FakeSession()
    user = admin_user()
    service = ProblemAuthoringAgentService(
        db,
        provider=SequenceProvider([authored_both_payload(), authored_both_payload()]),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    first_draft, first_run = service.create_import_draft(
        ProblemImportRequest(
            raw_material="External source says: implement a function that returns the given integer value unchanged.",
            difficulty="medium",
            tags=["Implementation"],
            mode="both",
            target_language="python",
            locale="zh",
            model_profile="deepseek-pro",
        ),
        user,
    )
    second_draft, second_run = service.retry_run(
        str(first_run.id),
        "继续修复",
        locale="zh",
        model_profile="deepseek-pro",
        current_user=user,
    )

    response = list_agent_sessions(
        run_type=None,
        status_filter=None,
        page=1,
        page_size=20,
        db=db,
        current_user=user,
    )

    assert len(response) == 1
    session = response[0]
    assert session.id == load_json(first_run.input_json, {})["agent_session_id"]
    assert session.draft_count == 2
    assert session.run_count == 2
    assert session.latest_draft is not None
    assert session.latest_draft.id == str(second_draft.id)
    assert {draft.id for draft in session.drafts} == {str(first_draft.id), str(second_draft.id)}
    assert {run.id for run in session.runs} == {str(first_run.id), str(second_run.id)}
    assert any("重试指导" in message.message for message in session.messages)


def test_structured_import_preflight_records_language_warning_before_model_rewrite():
    raw = """整数回显
题目描述

读入一个整数 n，输出 n。

样例 1
输入
7
输出
7
样例解释

输入是 7，所以输出 7。

题解

直接读入后输出。

Python 代码
```python
import sys


def main():
    sys.stdout.write(sys.stdin.read().strip())


main()
```
"""
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=SequenceProvider([authored_multilanguage_payload()]),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, run = service.create_import_draft(
        ProblemImportRequest(
            raw_material=raw,
            difficulty="easy",
            tags=["Implementation"],
            mode="acm",
            target_language="python",
            target_languages=["python", "cpp"],
            locale="zh",
            model_profile="deepseek-pro",
        ),
        admin_user(),
    )

    assert run.status == "succeeded"
    assert draft.status == "validated"
    assert load_json(draft.target_languages_json, []) == ["python", "cpp"]
    metadata = load_json(draft.source_metadata_json, {})
    preflight = metadata["structured_import_preflight"]
    assert preflight["effective_languages"] == ["python"]
    assert preflight["language_warnings"]
    validation = load_json(draft.validation_report_json, {})
    assert validation["passed"] is True


def test_import_request_rejects_short_or_too_large_raw_material():
    with pytest.raises(ValidationError):
        import_payload("too short")

    with pytest.raises(ValidationError):
        import_payload("x" * 30001)


def test_create_and_approve_draft_with_multiple_official_solution_languages():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_multilanguage_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    user = admin_user()

    draft, _run = service.create_draft(multilanguage_request_payload(), user)
    approved = service.approve_draft(str(draft.id), user)

    assert draft.status == "approved"
    assert approved.approved_problem_id is not None
    assert {solution.language for solution in db.data[Solution]} == {"python", "cpp", "java"}
    report = json.loads(draft.validation_report_json)
    assert {result["solution_language"] for result in report["case_results"]} == {"python", "cpp", "java"}


def test_create_and_approve_draft_persists_solution_visualization():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_visualization_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    user = admin_user()

    draft, _run = service.create_draft(request_payload(), user)

    draft_visualization = load_json(draft.visualization_json, {})
    assert draft_visualization["title"] == "Echo stdin scan"
    assert draft_visualization["steps"][0]["operation"] == "buffer = stdin.read()"
    assert draft_visualization["steps"][0]["state"]["table"]["buffer"] == "7"

    response = get_problem_draft(str(draft.id), db, user)
    assert response.visualization is not None
    assert response.visualization.title == "Echo stdin scan"
    assert response.visualization.steps[0].delta == "buffer now contains 7"
    assert response.visualization.steps[1].state["result"] == "7"

    approved = service.approve_draft(str(draft.id), user)
    assert approved.approved_problem_id is not None
    assert db.data[Problem][0].visualization_json == draft.visualization_json

    published = ProblemService(db).get_problem_by_id(str(approved.approved_problem_id))
    assert published is not None
    assert published.visualization is not None
    assert published.visualization["kind"] == "scan"
    assert published.visualization["steps"][0]["decision"].startswith("The public sample")
    assert published.visualization["steps"][1]["state"]["result"] == "7"


def test_problem_draft_response_preserves_dual_mode_solution_code_variants():
    db = FakeSession()
    user = admin_user()
    draft = ProblemDraft(
        id=uuid.uuid4(),
        title="Dual Echo",
        slug="dual-echo",
        description="Return the input value.",
        difficulty="easy",
        tags="[]",
        mode="both",
        input_format="One value.",
        output_format="Same value.",
        function_signature="def echo_value(value: int) -> int:",
        time_limit=1000,
        memory_limit=256,
        official_solution_language="python",
        official_solution_code="def echo_value(value: int) -> int:\n    return value\n",
        official_solution_explanation="Return the argument.",
        official_solutions_json=json.dumps(
            [
                {
                    "language": "python",
                    "code": "def echo_value(value: int) -> int:\n    return value\n",
                    "explanation": "Return the argument.",
                    "acm_code": "import sys\nprint(sys.stdin.read().strip())\n",
                    "function_code": "def echo_value(value: int) -> int:\n    return value\n",
                }
            ]
        ),
        testcases_json="[]",
        validation_report_json="{}",
        status="validated",
        created_by=user.id,
    )
    db.add(draft)

    response = get_problem_draft(str(draft.id), db, user)

    assert response.official_solutions[0].acm_code == "import sys\nprint(sys.stdin.read().strip())\n"
    assert response.official_solutions[0].function_code == "def echo_value(value: int) -> int:\n    return value\n"


def test_create_draft_requires_requested_official_solution_languages():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=SequenceProvider([authored_payload(public_count=1, hidden_count=0)] * 3),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, _run = service.create_draft(multilanguage_request_payload(), admin_user())

    assert draft.status == "validation_failed"
    report = json.loads(draft.validation_report_json)
    assert "official_solution_languages" in {
        check["name"] for check in report["checks"] if not check["passed"]
    }


def test_update_draft_revalidates_and_records_manual_step():
    db = FakeSession()
    user = admin_user()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    draft, _ = service.create_draft(request_payload(), user)

    updated = service.update_draft(
        str(draft.id),
        ProblemDraftUpdate(
            title="Echo Value",
            slug="echo-value",
            testcases=[
                {"input": "7", "output": "7", "is_hidden": False, "is_sample": True, "order": 1},
            ],
        ),
        user,
    )

    assert updated.title == "Echo Value"
    assert updated.slug == "echo-value"
    assert updated.status == "validated"
    assert len(db.data[AgentRun]) == 2
    assert db.data[AgentStep][-1].step_type == "manual_edit"


def test_production_manual_edit_reapplies_agent_quality_gate():
    db = FakeSession()
    user = admin_user()
    initial_service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload(public_count=1, hidden_count=0)),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    draft, _ = initial_service.create_draft(request_payload(), user)
    production_service = ProblemAuthoringAgentService(
        db,
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    updated = production_service.update_draft(
        str(draft.id),
        ProblemDraftUpdate(title="Manual quality check"),
        user,
    )

    assert updated.status == "validation_failed"
    report = load_json(updated.validation_report_json, {})
    assert report["deterministic_passed"] is True
    assert report["quality_evaluation"]["decision"] == "repair"
    assert db.data[AgentStep][-1].tool_name == "deterministic_manual_quality_gate"


def test_update_draft_persists_target_languages_and_requires_each_solution():
    db = FakeSession()
    user = admin_user()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload(public_count=1, hidden_count=0)),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    draft, _ = service.create_draft(request_payload(), user)

    updated = service.update_draft(
        str(draft.id),
        ProblemDraftUpdate(target_languages=["python", "cpp"]),
        user,
    )

    assert load_json(updated.target_languages_json, []) == ["python", "cpp"]
    assert updated.status == "validation_failed"
    report = json.loads(updated.validation_report_json)
    failed_checks = {check["name"] for check in report["checks"] if not check["passed"]}
    assert "official_solution_languages" in failed_checks


def test_update_draft_rejects_terminal_drafts():
    db = FakeSession()
    user = admin_user()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload(public_count=1, hidden_count=0)),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    draft, _ = service.create_draft(request_payload(), user)

    draft.status = "rejected"
    with pytest.raises(ValueError, match="Rejected drafts cannot be edited"):
        service.update_draft(str(draft.id), ProblemDraftUpdate(title="Nope"), user)

    draft.status = "approved"
    with pytest.raises(ValueError, match="Approved drafts cannot be edited"):
        service.update_draft(str(draft.id), ProblemDraftUpdate(title="Nope"), user)


def test_update_draft_rejects_duplicate_manual_slug():
    db = FakeSession()
    user = admin_user()
    db.add(
        Problem(
            id=uuid.uuid4(),
            title="Taken",
            slug="taken-slug",
            description="Existing problem.",
            difficulty=Difficulty.EASY,
            mode="acm",
        )
    )
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    draft, _ = service.create_draft(request_payload(), user)

    with pytest.raises(ValueError, match="Slug already exists: taken-slug"):
        service.update_draft(str(draft.id), ProblemDraftUpdate(slug="taken-slug"), user)

    assert draft.slug == "echo-number"


def test_update_draft_ignores_failed_or_rejected_drafts_when_checking_slug():
    db = FakeSession()
    user = admin_user()
    for status in ["validation_failed", "rejected", "approved"]:
        db.add(
            ProblemDraft(
                id=uuid.uuid4(),
                title=f"Historical {status}",
                slug=f"historical-{status}",
                description="Historical draft.",
                difficulty="easy",
                tags="[]",
                mode="acm",
                official_solution_language="python",
                official_solution_code="print(1)",
                official_solution_explanation="Return one.",
                testcases_json="[]",
                validation_report_json="{}",
                status=status,
                created_by=user.id,
            )
        )
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    draft, _ = service.create_draft(request_payload(), user)

    updated = service.update_draft(
        str(draft.id),
        ProblemDraftUpdate(slug="historical-validation-failed"),
        user,
    )

    assert updated.slug == "historical-validation-failed"


def test_update_draft_rejects_slug_used_by_validated_draft():
    db = FakeSession()
    user = admin_user()
    db.add(
        ProblemDraft(
            id=uuid.uuid4(),
            title="Active Draft",
            slug="active-draft",
            description="Validated draft.",
            difficulty="easy",
            tags="[]",
            mode="acm",
            official_solution_language="python",
            official_solution_code="print(1)",
            official_solution_explanation="Return one.",
            testcases_json="[]",
            validation_report_json="{}",
            status="validated",
            created_by=user.id,
        )
    )
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    draft, _ = service.create_draft(request_payload(), user)

    with pytest.raises(ValueError, match="Slug already exists: active-draft"):
        service.update_draft(str(draft.id), ProblemDraftUpdate(slug="active-draft"), user)


def test_create_draft_repairs_validation_failure_and_saves_validated_draft():
    db = FakeSession()
    provider = SequenceProvider(
        [
            authored_payload(public_count=0, hidden_count=0),
            authored_payload(public_count=1, hidden_count=0),
        ]
    )
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, _run = service.create_draft(request_payload(), admin_user())

    assert draft.status == "validated"
    assert len(provider.calls) == 2
    validation_steps = [step for step in db.data[AgentStep] if step.step_type == "validation"]
    assert len(validation_steps) == 2
    assert load_json(validation_steps[0].input_json, {})["attempt"] == 1
    assert load_json(validation_steps[1].input_json, {})["attempt"] == 2


def test_create_draft_persists_last_failed_draft_after_configured_repairs(monkeypatch):
    monkeypatch.setattr(settings, "AI_AUTHORING_REPAIR_ATTEMPTS", 2)
    db = FakeSession()
    provider = SequenceProvider([authored_payload(public_count=0, hidden_count=0)] * 3)
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, _run = service.create_draft(request_payload(), admin_user())

    assert draft.status == "validation_failed"
    assert len(provider.calls) == 3
    report = json.loads(draft.validation_report_json)
    assert report["public_sample_count"] == 0
    failed_checks = {check["name"] for check in report["checks"] if not check["passed"]}
    assert {"testcase_count", "public_sample_count"} <= failed_checks


def test_authoring_repair_attempts_default_and_cap(monkeypatch):
    monkeypatch.setattr(settings, "AI_AUTHORING_REPAIR_ATTEMPTS", 4)
    assert authoring_repair_attempts() == 4

    monkeypatch.setattr(settings, "AI_AUTHORING_REPAIR_ATTEMPTS", 99)
    assert authoring_repair_attempts() == 8


def test_validation_accepts_simple_problem_without_hidden_cases():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload(public_count=1, hidden_count=0)),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )

    draft, _run = service.create_draft(request_payload(), admin_user())

    assert draft.status == "validated"
    report = json.loads(draft.validation_report_json)
    assert report["public_sample_count"] == 1
    assert report["hidden_testcase_count"] == 0


def test_validation_accepts_both_mode_with_acm_and_function_contracts():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_both_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    request = ProblemAuthoringRequest(
        topic="echo value",
        difficulty="easy",
        tags=["io"],
        mode="both",
        target_language="python",
        locale="en",
        model_profile="default",
    )

    draft, _run = service.create_draft(request, admin_user())

    assert draft.status == "validated"
    assert draft.mode == "both"
    report = json.loads(draft.validation_report_json)
    passed_checks = {check["name"] for check in report["checks"] if check["passed"]}
    assert {"input_format", "output_format", "function_signature", "function_testcase_inputs"} <= passed_checks
    assert {result["execution_mode"] for result in report["case_results"]} == {"function"}
    assert {result["validation_mode"] for result in report["case_results"]} == {"canonical_function"}
    assert {result["problem_mode"] for result in report["case_results"]} == {"both"}


def test_both_mode_validation_uses_per_solution_acm_code_availability():
    payload = json.loads(authored_both_payload())
    payload["official_solutions"] = [
        {
            "language": "python",
            "code": "def echo_value(value: int) -> int:\n    return value\n",
            "function_code": "def echo_value(value: int) -> int:\n    return value\n",
            "acm_code": "import sys\nprint(sys.stdin.read().strip())\n",
            "explanation": "Echo the value in Python.",
        },
        {
            "language": "cpp",
            "code": "int echo_value(int value) { return value; }\n",
            "explanation": "Echo the value in C++ function mode.",
        },
    ]
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(json.dumps(payload)),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    request = ProblemAuthoringRequest(
        topic="echo value",
        difficulty="easy",
        tags=["io"],
        mode="both",
        target_language="python",
        target_languages=["python", "cpp"],
        locale="en",
        model_profile="default",
    )

    draft, _run = service.create_draft(request, admin_user())

    report = json.loads(draft.validation_report_json)
    modes_by_language: dict[str, set[str]] = {}
    validation_modes_by_language: dict[str, set[str]] = {}
    for result in report["case_results"]:
        modes_by_language.setdefault(result["solution_language"], set()).add(result["execution_mode"])
        validation_modes_by_language.setdefault(result["solution_language"], set()).add(result["validation_mode"])
    assert draft.status == "validated"
    assert modes_by_language["python"] == {"acm", "function"}
    assert modes_by_language["cpp"] == {"function"}
    assert validation_modes_by_language["cpp"] == {"canonical_function"}


def test_function_draft_auto_adds_acm_metadata_and_promotes_to_both():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_function_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    request = ProblemAuthoringRequest(
        topic="echo value",
        difficulty="easy",
        tags=["io"],
        mode="function",
        target_language="python",
        locale="en",
        model_profile="default",
    )

    draft, _run = service.create_draft(request, admin_user())

    assert draft.status == "validated"
    assert draft.mode == "both"
    testcases = load_json(draft.testcases_json, [])
    metadata = testcases[0]["io_metadata"]
    assert metadata["function"]["input"] == "7"
    assert metadata["acm"]["input"] == "7"
    assert metadata["acm"]["generated_format"] == "structured-acm"

    approved = service.approve_draft(str(draft.id), admin_user())
    assert approved.approved_problem_id is not None
    assert db.data[Problem][0].mode == "both"
    persisted_metadata = json.loads(db.data[OJTestCase][0].io_metadata_json)
    assert persisted_metadata["acm"]["input"] == "7"


def test_authoring_output_match_accepts_json_string_expected_value():
    validator = ProblemDraftValidationAdapter(EchoExecutor())

    assert validator._outputs_match("qiu qiu", '"qiu qiu"')


def test_official_solution_code_normalizes_smart_quotes():
    solution = AuthoredOfficialSolution(
        language="c",
        code="const char* print_test() { return ”test”; }\n",
        explanation="Return a fixed string.",
    )

    assert 'return "test";' in solution.code
    assert "”" not in solution.code


def test_admin_solution_upsert_normalizes_smart_quotes():
    payload = AdminSolutionUpsert(
        language="java",
        code="return ”test”;",
        explanation="Return a fixed string.",
    )

    assert payload.code == 'return "test";'


def test_validation_error_message_distinguishes_wrong_answer_from_executor_ac():
    validator = ProblemDraftValidationAdapter(EchoExecutor())

    assert (
        validator._safe_case_error("ac", passed=False)
        == "Official solution output did not match expected output during validation."
    )


def test_model_validation_error_sanitizes_raw_payload_values():
    payload = json.loads(authored_payload())
    payload["time_limit"] = "SECRET_TIME_LIMIT"
    payload["hidden_testcases"][0]["input"] = "SECRET_HIDDEN_INPUT"
    service = ProblemAuthoringAgentService(FakeSession(), provider=FakeProvider(json.dumps(payload)))

    with pytest.raises(ValueError) as exc_info:
        service._parse_model_response(json.dumps(payload))

    message = str(exc_info.value)
    assert "time_limit" in message
    assert "int_parsing" in message
    assert "SECRET" not in message
    assert "hidden_testcases" not in message


def test_authored_visualization_step_requires_teaching_state():
    with pytest.raises(ValidationError) as empty_state:
        AuthoredVisualizationStep(
            title="Generic step",
            description="This step has no visual state.",
            operation="scan item",
            decision="The item is next.",
            state={},
        )

    assert "renderable state" in str(empty_state.value)

    with pytest.raises(ValidationError) as missing_guidance:
        AuthoredVisualizationStep(
            title="Generic step",
            description="This step has state but no concrete teaching guidance.",
            operation="scan item",
            state={"array": [1]},
        )

    assert "operation, decision, and delta" in str(missing_guidance.value)


def test_extract_json_handles_large_noisy_prefix_without_retrying_every_brace():
    service = ProblemAuthoringAgentService(FakeSession(), provider=FakeProvider("{}"))
    raw = "{" * 300 + 'noise before json {"message": "ok", "items": [1, 2, 3]} trailing text'

    assert service._extract_json(raw) == {"message": "ok", "items": [1, 2, 3]}


def test_function_call_arg_normalizer_accepts_deepseek_shapes():
    assert normalize_function_call_args('{"nums":[-1,0,1]}', ["nums"]) == [[-1, 0, 1]]
    assert normalize_function_call_args("[[2,7,11,15],9]", ["nums", "target"]) == [[2, 7, 11, 15], 9]
    assert normalize_function_call_args('{"args":[[2,7,11,15],9]}', ["nums", "target"]) == [[2, 7, 11, 15], 9]


def test_function_call_arg_normalizer_rejects_count_mismatch_safely():
    with pytest.raises(ValueError, match="argument count"):
        normalize_function_call_args("[[2,7,11,15]]", ["nums", "target"])


def test_approve_draft_creates_problem_testcases_and_solution_with_hidden_cases():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    user = admin_user()
    draft, _run = service.create_draft(request_payload(), user)

    approved = service.approve_draft(str(draft.id), user)

    assert approved.status == "approved"
    assert len(db.data[Problem]) == 1
    assert db.data[Problem][0].mode == "acm"
    assert db.data[Problem][0].input_format == "One value."
    assert len(db.data[OJTestCase]) == 8
    assert len(db.data[Solution]) == 1
    hidden_cases = [testcase for testcase in db.data[OJTestCase] if testcase.is_hidden]
    assert len(hidden_cases) == 6
    assert all(testcase.is_sample is False for testcase in hidden_cases)


def test_approving_approved_draft_is_idempotent():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload()),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    user = admin_user()
    draft, _run = service.create_draft(request_payload(), user)

    service.approve_draft(str(draft.id), user)
    service.approve_draft(str(draft.id), user)

    assert len(db.data[Problem]) == 1


def test_validation_failure_keeps_draft_validation_failed():
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload()),
        validator=ProblemDraftValidationAdapter(FailingExecutor()),
    )

    draft, _run = service.create_draft(request_payload(), admin_user())

    assert draft.status == "validation_failed"
    report = json.loads(draft.validation_report_json)
    assert report["passed"] is False
    assert any(check["name"] == "official_solution" for check in report["checks"] if not check["passed"])


def test_validation_failure_sanitizes_executor_error_detail():
    payload = json.loads(authored_payload())
    payload["hidden_testcases"][0]["input"] = "SECRET_HIDDEN_INPUT"
    payload["hidden_testcases"][0]["output"] = "SECRET_EXPECTED_OUTPUT"
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(json.dumps(payload)),
        validator=ProblemDraftValidationAdapter(SecretFailingExecutor()),
    )

    draft, run = service.create_draft(request_payload(), admin_user())

    assert draft.status == "validation_failed"
    report = draft.validation_report_json
    run_output = run.output_json
    assert "SECRET_HIDDEN_INPUT" not in report
    assert "SECRET_EXPECTED_OUTPUT" not in report
    assert "SECRET_ACTUAL_OUTPUT" not in report
    assert "SECRET_HIDDEN_INPUT" not in run_output
    assert "SECRET_EXPECTED_OUTPUT" not in run_output
    assert "SECRET_ACTUAL_OUTPUT" not in run_output


def test_validation_repair_prompt_omits_hidden_testcase_content():
    payload = json.loads(authored_payload())
    payload["hidden_testcases"][0]["input"] = "SECRET_HIDDEN_INPUT"
    payload["hidden_testcases"][0]["output"] = "SECRET_EXPECTED_OUTPUT"
    payload["hint"] = "Do not rely on SECRET_HIDDEN_INPUT."
    payload["validation_notes"] = "The hidden output SECRET_EXPECTED_OUTPUT catches hard-coded answers."
    payload["official_solution_code"] = "import sys\n# SECRET_HIDDEN_INPUT\nprint(sys.stdin.read().strip())\n"
    payload["official_solutions"] = [
        {
            "language": "python",
            "code": payload["official_solution_code"],
            "explanation": "Avoid SECRET_EXPECTED_OUTPUT in hard-coded outputs.",
        }
    ]
    provider = SequenceProvider([json.dumps(payload)] * 3)
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(SecretFailingExecutor()),
    )

    draft, run = service.create_draft(request_payload(), admin_user())

    assert draft.status == "validation_failed"
    prompts = "\n".join(user_prompt for _system_prompt, user_prompt in provider.calls)
    assert "SECRET_HIDDEN_INPUT" not in prompts
    assert "SECRET_EXPECTED_OUTPUT" not in prompts
    assert "SECRET_ACTUAL_OUTPUT" not in prompts
    assert "SECRET_HIDDEN_INPUT" not in run.output_json
    assert "SECRET_EXPECTED_OUTPUT" not in run.output_json


def test_validation_repair_prompt_redacts_short_hidden_testcase_values():
    payload = json.loads(authored_payload())
    payload["hidden_testcases"][0]["input"] = "xy"
    payload["hidden_testcases"][0]["output"] = "zz"
    payload["hint"] = "Do not rely on xy."
    payload["validation_notes"] = "The hidden output zz catches hard-coded answers."
    payload["official_solutions"] = [
        {
            "language": "python",
            "code": "import sys\n# xy\nprint(sys.stdin.read().strip())\n",
            "explanation": "Avoid zz in hard-coded outputs.",
        }
    ]
    provider = SequenceProvider([json.dumps(payload)] * 3)
    db = FakeSession()
    service = ProblemAuthoringAgentService(
        db,
        provider=provider,
        validator=ProblemDraftValidationAdapter(SecretFailingExecutor()),
    )

    draft, _run = service.create_draft(request_payload(), admin_user())

    assert draft.status == "validation_failed"
    prompts = "\n".join(user_prompt for _system_prompt, user_prompt in provider.calls)
    assert "xy" not in prompts
    assert "zz" not in prompts


def test_generate_draft_solution_uses_public_context_and_redacts_hidden_content():
    db = FakeSession()
    create_service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload(public_count=1, hidden_count=1)),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    draft, _run = create_service.create_draft(request_payload(), admin_user())
    testcases = load_json(draft.testcases_json, [])
    testcases[1]["input"] = "SECRET_HIDDEN_INPUT"
    testcases[1]["output"] = "SECRET_EXPECTED_OUTPUT"
    draft.testcases_json = json.dumps(testcases)
    draft.hint = "Do not mention SECRET_HIDDEN_INPUT."
    draft.official_solutions_json = json.dumps(
        [
            {
                "language": "python",
                "code": "import sys\n# SECRET_HIDDEN_INPUT\nprint(sys.stdin.read().strip())\n",
                "explanation": "Avoid hard-coding SECRET_EXPECTED_OUTPUT.",
            }
        ]
    )
    provider = SequenceProvider(
        [
            json.dumps(
                {
                    "language": "cpp",
                    "code": "#include <bits/stdc++.h>\nusing namespace std;\nint main(){string s; getline(cin,s); cout<<s;}\n",
                    "explanation": "Read one line and print it.",
                }
            )
        ]
    )
    solution_service = ProblemAuthoringAgentService(db, provider=provider)

    solution = solution_service.generate_solution_for_draft(str(draft.id), "cpp", "default", "en", admin_user())

    assert solution.language == "cpp"
    assert "getline" in solution.code
    prompts = "\n".join(user_prompt for _system_prompt, user_prompt in provider.calls)
    assert "SECRET_HIDDEN_INPUT" not in prompts
    assert "SECRET_EXPECTED_OUTPUT" not in prompts
    assert '"public_sample_testcases"' in prompts
    assert db.data[AgentRun][-1].run_type == "problem_authoring_solution"


def test_generate_draft_solution_redacts_short_hidden_values_from_context():
    db = FakeSession()
    create_service = ProblemAuthoringAgentService(
        db,
        provider=FakeProvider(authored_payload(public_count=1, hidden_count=1)),
        validator=ProblemDraftValidationAdapter(EchoExecutor()),
    )
    draft, _run = create_service.create_draft(request_payload(), admin_user())
    testcases = load_json(draft.testcases_json, [])
    testcases[1]["input"] = "xy"
    testcases[1]["output"] = "zz"
    draft.testcases_json = json.dumps(testcases)
    draft.hint = "Do not mention xy."
    draft.official_solutions_json = json.dumps(
        [
            {
                "language": "python",
                "code": "import sys\n# xy\nprint(sys.stdin.read().strip())\n",
                "explanation": "Avoid hard-coding zz.",
            }
        ]
    )
    provider = SequenceProvider(
        [
            json.dumps(
                {
                    "language": "cpp",
                    "code": "#include <bits/stdc++.h>\nusing namespace std;\nint main(){string s; getline(cin,s); cout<<s;}\n",
                    "explanation": "Read one line and print it.",
                }
            )
        ]
    )
    solution_service = ProblemAuthoringAgentService(db, provider=provider)

    solution_service.generate_solution_for_draft(str(draft.id), "cpp", "default", "en", admin_user())

    prompts = "\n".join(user_prompt for _system_prompt, user_prompt in provider.calls)
    assert "xy" not in prompts
    assert "zz" not in prompts


def test_admin_can_manage_problem_testcases_with_hidden_content():
    db = FakeSession()
    problem = Problem(
        id=uuid.uuid4(),
        title="Admin Case",
        slug="admin-case",
        description="Admin testcase management.",
        difficulty=Difficulty.EASY,
        mode="acm",
    )
    hidden_case = OJTestCase(
        id=uuid.uuid4(),
        problem_id=problem.id,
        input="SECRET_ADMIN_INPUT",
        output="SECRET_ADMIN_INPUT",
        is_hidden=True,
        is_sample=False,
        score=10,
        order=1,
        io_metadata_json=json.dumps({"acm": {"input": "SECRET_ADMIN_INPUT", "output": "SECRET_ADMIN_INPUT"}}),
    )
    db.add(problem)
    db.add(hidden_case)
    user = admin_user()

    list_response = list_testcases(str(problem.id), db, user)
    assert list_response["data"][0]["input"] == "SECRET_ADMIN_INPUT"

    create_response = create_testcase(
        str(problem.id),
        AdminTestCaseCreate(input="2", output="2", is_hidden=True, is_sample=True, score=5),
        db,
        user,
    )
    created = create_response["data"]
    assert created["order"] == 2
    assert created["is_hidden"] is True
    assert created["is_sample"] is False

    patch_response = update_testcase(
        str(hidden_case.id),
        AdminTestCaseUpdate(input="updated", output="ok", io_metadata=None, is_hidden=False, is_sample=True, order=3),
        db,
        user,
    )
    patched = patch_response["data"]
    assert patched["input"] == "updated"
    assert patched["is_hidden"] is False
    assert patched["is_sample"] is True
    assert patched["order"] == 3
    assert patched["io_metadata"] is None
    assert hidden_case.io_metadata_json is None

    delete_response = delete_testcase(created["id"], db, user)
    assert delete_response["success"] is True
    assert len(db.data[OJTestCase]) == 1


def test_admin_can_delete_problem_and_related_rows():
    db = FakeSession()
    user = admin_user()
    problem = Problem(
        id=uuid.uuid4(),
        title="Delete Me",
        slug="delete-me",
        description="Temporary problem.",
        difficulty=Difficulty.EASY,
        mode="acm",
    )
    testcase = OJTestCase(
        id=uuid.uuid4(),
        problem_id=problem.id,
        input="1",
        output="1",
        is_hidden=False,
        is_sample=True,
        score=10,
        order=1,
    )
    submission = Submission(
        id=uuid.uuid4(),
        user_id=user.id,
        problem_id=problem.id,
        code="print(1)",
        language="python",
    )
    testcase_result = CaseResultModel(
        id=uuid.uuid4(),
        submission_id=submission.id,
        testcase_id=testcase.id,
        status=SubmissionResult.AC,
        input="1",
        expected_output="1",
        actual_output="1",
    )
    solution = Solution(
        id=uuid.uuid4(),
        problem_id=problem.id,
        language="python",
        code="print(1)",
        explanation="Return one.",
        is_official=True,
    )
    discussion = ProblemDiscussion(
        id=uuid.uuid4(),
        problem_id=problem.id,
        user_id=user.id,
        body="Shared note",
    )
    draft = ProblemDraft(
        id=uuid.uuid4(),
        title="Delete Me",
        slug="delete-me",
        description="Temporary problem.",
        difficulty="easy",
        tags="[]",
        mode="acm",
        official_solution_language="python",
        official_solution_code="print(1)",
        official_solution_explanation="Return one.",
        testcases_json="[]",
        validation_report_json="{}",
        status="approved",
        created_by=user.id,
        approved_problem_id=problem.id,
    )
    for item in [problem, testcase, submission, testcase_result, solution, discussion, draft]:
        db.add(item)

    response = delete_problem(str(problem.id), db, user)

    assert response["success"] is True
    assert response["deleted"]["testcases"] == 1
    assert response["deleted"]["submissions"] == 1
    assert response["deleted"]["testcase_results"] == 1
    assert response["deleted"]["solutions"] == 1
    assert response["deleted"]["discussions"] == 1
    assert response["deleted"]["draft_links_cleared"] == 1
    assert db.data[Problem] == []
    assert db.data[OJTestCase] == []
    assert db.data[Submission] == []
    assert db.data[CaseResultModel] == []
    assert db.data[Solution] == []
    assert db.data[ProblemDiscussion] == []
    assert draft.approved_problem_id is None


def test_admin_can_edit_problem_core_fields_and_manage_official_solutions():
    db = FakeSession()
    user = admin_user()
    problem = Problem(
        id=uuid.uuid4(),
        title="Original",
        slug="original",
        description="Original description.",
        difficulty=Difficulty.EASY,
        mode="acm",
        hint="Old hint.",
    )
    existing = Problem(
        id=uuid.uuid4(),
        title="Existing",
        slug="existing",
        description="Existing problem.",
        difficulty=Difficulty.EASY,
        mode="acm",
    )
    db.add(problem)
    db.add(existing)

    with pytest.raises(HTTPException) as exc_info:
        update_problem(str(problem.id), AdminProblemUpdate(slug="existing"), db, user)
    assert exc_info.value.status_code == 400

    update_problem(
        str(problem.id),
        AdminProblemUpdate(
            title="Updated",
            slug="updated",
            mode="both",
            function_signature="def updated(value: int) -> int:",
            input_format="JSON value.",
            output_format="Same value.",
            hint=None,
            time_limit=1500,
            memory_limit=512,
        ),
        db,
        user,
    )
    assert problem.slug == "updated"
    assert problem.mode == "both"
    assert problem.function_signature == "def updated(value: int) -> int:"
    assert problem.hint is None
    assert problem.time_limit == 1500
    assert problem.memory_limit == 512

    created = upsert_solution(
        str(problem.id),
        AdminSolutionUpsert(
            language="python",
            code="def updated(value: int) -> int:\n    return value\n",
            explanation="Return the argument.",
            time_complexity="O(1)",
            space_complexity="O(1)",
        ),
        db,
        user,
    )["data"]
    assert created["language"] == "python"
    assert list_solutions(str(problem.id), db, user)["data"][0]["code"].startswith("def updated")

    assert delete_solution(str(problem.id), "python", db, user)["success"] is True
    assert list_solutions(str(problem.id), db, user)["data"] == []


def test_admin_problem_revalidate_runs_all_official_solutions_without_hidden_content(monkeypatch):
    monkeypatch.setattr(
        "backend.api.admin.ProblemDraftValidationAdapter",
        lambda: ProblemDraftValidationAdapter(EchoExecutor()),
    )
    db = FakeSession()
    user = admin_user()
    problem = Problem(
        id=uuid.uuid4(),
        title="Echo",
        slug="echo",
        description="Echo stdin.",
        difficulty=Difficulty.EASY,
        mode="acm",
        input_format="One value.",
        output_format="Same value.",
    )
    public_case = OJTestCase(
        id=uuid.uuid4(),
        problem_id=problem.id,
        input="1",
        output="1",
        is_hidden=False,
        is_sample=True,
        score=10,
        order=1,
    )
    hidden_case = OJTestCase(
        id=uuid.uuid4(),
        problem_id=problem.id,
        input="SECRET_ADMIN_INPUT",
        output="SECRET_ADMIN_INPUT",
        is_hidden=True,
        is_sample=False,
        score=10,
        order=2,
    )
    solution = Solution(
        id=uuid.uuid4(),
        problem_id=problem.id,
        language="python",
        code="import sys\nprint(sys.stdin.read().strip())\n",
        explanation="Echo stdin.",
        time_complexity="O(n)",
        space_complexity="O(n)",
        is_official=True,
    )
    problem.testcases = [public_case, hidden_case]
    problem.solutions = [solution]
    for item in [problem, public_case, hidden_case, solution]:
        db.add(item)

    response = revalidate_problem(str(problem.id), db, user)

    report = response["data"]
    assert report["passed"] is True, report
    assert report["public_sample_count"] == 1
    assert report["hidden_testcase_count"] == 1
    serialized = json.dumps(report)
    assert "SECRET_ADMIN_INPUT" not in serialized


def test_admin_problem_revalidate_both_mode_uses_canonical_function_solution(monkeypatch):
    monkeypatch.setattr(
        "backend.api.admin.ProblemDraftValidationAdapter",
        lambda: ProblemDraftValidationAdapter(EchoExecutor()),
    )
    db = FakeSession()
    user = admin_user()
    problem = Problem(
        id=uuid.uuid4(),
        title="Echo Both",
        slug="echo-both",
        description="Return the input value.",
        difficulty=Difficulty.EASY,
        mode="both",
        input_format="JSON value.",
        output_format="Returned value.",
        function_signature="def echo_value(value: int) -> int:",
    )
    public_case = OJTestCase(
        id=uuid.uuid4(),
        problem_id=problem.id,
        input="7",
        output="7",
        is_hidden=False,
        is_sample=True,
        score=10,
        order=1,
    )
    solution = Solution(
        id=uuid.uuid4(),
        problem_id=problem.id,
        language="python",
        code="def echo_value(value: int) -> int:\n    return value\n",
        explanation="Return the argument.",
        time_complexity="O(1)",
        space_complexity="O(1)",
        is_official=True,
    )
    problem.testcases = [public_case]
    problem.solutions = [solution]
    for item in [problem, public_case, solution]:
        db.add(item)

    report = revalidate_problem(str(problem.id), db, user)["data"]

    assert report["passed"] is True, report
    assert {result["execution_mode"] for result in report["case_results"]} == {"function"}
    assert {result["validation_mode"] for result in report["case_results"]} == {"canonical_function"}
    assert {result["problem_mode"] for result in report["case_results"]} == {"both"}


def test_admin_problem_solution_generation_context_redacts_hidden_content(monkeypatch):
    captured: dict[str, Any] = {}

    class FakeSolutionService:
        def __init__(self, db):
            self.db = db

        def generate_solution_from_context(self, context, language, model_profile):
            captured["context"] = context
            captured["language"] = language
            captured["model_profile"] = model_profile
            return AuthoredOfficialSolution(
                language=language,
                code="def solve(value: int) -> int:\n    return value\n",
                explanation="Return the argument.",
            )

    monkeypatch.setattr("backend.api.admin.ProblemAuthoringAgentService", FakeSolutionService)
    db = FakeSession()
    user = admin_user()
    problem = Problem(
        id=uuid.uuid4(),
        title="Secret",
        slug="secret",
        description="Visible statement.",
        difficulty=Difficulty.EASY,
        mode="both",
        input_format="JSON value.",
        output_format="Returned value.",
        function_signature="def solve(value: int) -> int:",
        hint="Do not mention SECRET_HIDDEN_INPUT.",
    )
    public_case = OJTestCase(
        id=uuid.uuid4(),
        problem_id=problem.id,
        input="1",
        output="1",
        is_hidden=False,
        is_sample=True,
        score=10,
        order=1,
    )
    hidden_case = OJTestCase(
        id=uuid.uuid4(),
        problem_id=problem.id,
        input="SECRET_HIDDEN_INPUT",
        output="SECRET_EXPECTED_OUTPUT",
        is_hidden=True,
        is_sample=False,
        score=10,
        order=2,
    )
    solution = Solution(
        id=uuid.uuid4(),
        problem_id=problem.id,
        language="python",
        code="# SECRET_HIDDEN_INPUT\n"
        "def solve(value: int) -> int:\n"
        "    return value\n",
        explanation="Avoid SECRET_EXPECTED_OUTPUT.",
        is_official=True,
    )
    problem.testcases = [public_case, hidden_case]
    problem.solutions = [solution]
    for item in [problem, public_case, hidden_case, solution]:
        db.add(item)

    generated = generate_solution(
        str(problem.id),
        AdminSolutionGenerateRequest(
            language="cpp",
            locale="zh",
            model_profile="default",
        ),
        db,
        user,
    )

    assert generated.language == "cpp"
    serialized_context = json.dumps(captured["context"], ensure_ascii=False)
    assert "SECRET_HIDDEN_INPUT" not in serialized_context
    assert "SECRET_EXPECTED_OUTPUT" not in serialized_context
    assert captured["context"]["hidden_testcase_count"] == 1
    assert captured["context"]["public_sample_testcases"][0]["input"] == "1"


def test_admin_problem_solution_generation_context_redacts_short_hidden_values(monkeypatch):
    captured: dict[str, Any] = {}

    class FakeSolutionService:
        def __init__(self, db):
            self.db = db

        def generate_solution_from_context(self, context, language, model_profile):
            captured["context"] = context
            return AuthoredOfficialSolution(
                language=language,
                code="def solve(value: int) -> int:\n    return value\n",
                explanation="Return the argument.",
            )

    monkeypatch.setattr("backend.api.admin.ProblemAuthoringAgentService", FakeSolutionService)
    db = FakeSession()
    user = admin_user()
    problem = Problem(
        id=uuid.uuid4(),
        title="Short Secret",
        slug="short-secret",
        description="Visible statement.",
        difficulty=Difficulty.EASY,
        mode="both",
        input_format="JSON value.",
        output_format="Returned value.",
        function_signature="def solve(value: int) -> int:",
        hint="Do not mention xy.",
    )
    public_case = OJTestCase(
        id=uuid.uuid4(),
        problem_id=problem.id,
        input="1",
        output="1",
        is_hidden=False,
        is_sample=True,
        score=10,
        order=1,
    )
    hidden_case = OJTestCase(
        id=uuid.uuid4(),
        problem_id=problem.id,
        input="xy",
        output="zz",
        is_hidden=True,
        is_sample=False,
        score=10,
        order=2,
    )
    solution = Solution(
        id=uuid.uuid4(),
        problem_id=problem.id,
        language="python",
        code="# xy\n"
        "def solve(value: int) -> int:\n"
        "    return value\n",
        explanation="Avoid zz.",
        is_official=True,
    )
    problem.testcases = [public_case, hidden_case]
    problem.solutions = [solution]
    for item in [problem, public_case, hidden_case, solution]:
        db.add(item)

    generate_solution(
        str(problem.id),
        AdminSolutionGenerateRequest(
            language="cpp",
            locale="zh",
            model_profile="default",
        ),
        db,
        user,
    )

    serialized_context = json.dumps(captured["context"], ensure_ascii=False)
    assert "xy" not in serialized_context
    assert "zz" not in serialized_context
