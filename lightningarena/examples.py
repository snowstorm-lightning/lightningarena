"""Deterministic demonstration policies, separate from task data and private grading."""

from lightningarena.agents import CodingAgent, ScriptedAgent, SingleShotAgent
from lightningarena.model_clients import MockModelClient
from lightningarena.workspaces import diff

TWO_SUM = """def two_sum(nums, target):
    seen = {}
    for i, value in enumerate(nums):
        if target - value in seen:
            return [seen[target - value], i]
        seen[value] = i
"""
FIXED = "sum(values) / len(values) if values else 0.0"


def scripted_actions(task):
    yield {"type": "list_files"}
    if task.interface:
        path = "solution.py"
        yield {"type": "read_file", "path": path}
        wrong, answer = "def two_sum(nums, target): return [0, 1]\n", TWO_SUM
        if task.interface == "stdio":
            driver = dict(task.files)[path] + "print(json.dumps(two_sum(nums, target)))\n"
            wrong, answer = wrong + driver, answer + driver
        yield {"type": "write_file", "path": path, "text": wrong}
        yield {"type": "run_tests"}
        yield {"type": "write_file", "path": path, "text": answer}
    else:
        path = "src/stats.py"
        yield {"type": "search", "query": "mean"}
        yield {"type": "read_file", "path": path}
        yield {"type": "run_tests"}
        original = dict(task.files)
        partial = {**original, path: original[path].replace("sum(values) / len(values)", "0.0")}
        yield {"type": "apply_patch", "patch": diff(original, partial)}
        yield {"type": "run_tests"}
        yield {"type": "read_file", "path": path}
        yield {"type": "edit_file", "path": path, "old": "0.0", "new": FIXED}
    yield {"type": "run_tests"}
    yield {"type": "get_diff"}
    yield {"type": "finish"}


def example_agent(task, name="scripted", *, context=None):
    actions = list(scripted_actions(task))
    if name == "scripted":
        return ScriptedAgent(actions)
    if name == "mock":
        return CodingAgent(MockModelClient([{"action": a} for a in actions]), context=context)
    if name == "single":
        if task.interface:
            edit = actions[-4]
        else:
            edit = {
                "type": "write_file",
                "path": "src/stats.py",
                "text": "def mean(values):\n    return " + FIXED + "\n",
            }
        return SingleShotAgent(MockModelClient([{"action": edit}]), context=context)
    raise ValueError("Unknown example agent")
