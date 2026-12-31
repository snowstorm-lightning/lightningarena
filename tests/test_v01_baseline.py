"""Public examples only. Never evaluate candidate programs in this interpreter."""

import os
import time
import tomllib
from pathlib import Path

import pytest

from backend.core.config import settings
from backend.sandbox.executor import SandboxExecutor
from backend.services.function_mode import wrap_function_submission
from backend.services.problem_authoring_agent import ProblemDraftValidationAdapter
from backend.worker.tasks.judge_task import _outputs_match

EXAMPLES = Path(__file__).parents[1] / "lightningarena/datasets/examples"
TWO_SUM = tomllib.loads((EXAMPLES / "two-sum/task.toml").read_text())
STATS = tomllib.loads((EXAMPLES / "stats/task.toml").read_text())


@pytest.mark.parametrize(
    "actual,expected,match",
    [
        ("[0, 1]", "[0,1]", True),
        ("hello", '"hello"', True),
        ('"hello"', "hello", True),
        ("[1, 0]", "[0,1]", False),
        ("", "0", False),
    ],
)
def test_oj_and_authoring_agree(actual, expected, match):
    adapter = ProblemDraftValidationAdapter()
    assert adapter._outputs_match(actual, expected) is match
    assert _outputs_match(actual, expected) is match


@pytest.fixture
def judge(monkeypatch):
    if os.getenv("ARENA_TEST_DOCKER") != "1":
        pytest.skip("requires Docker and the local judge image")
    monkeypatch.setattr(settings, "JUDGE_USE_DOCKER", True)
    monkeypatch.setattr(settings, "ALLOW_UNSAFE_LOCAL_EXECUTION", False)
    executor = SandboxExecutor()
    client = executor.docker_client
    assert client is not None
    try:
        print("image", client.images.get(settings.JUDGE_CONTAINER_IMAGE).id)
        from docker.models.containers import Container

        start_container = Container.start

        def measure_start(container, **kwargs):
            start = time.monotonic()
            start_container(container, **kwargs)
            print("start_ms", round(1000 * (time.monotonic() - start)))

        monkeypatch.setattr(Container, "start", measure_start)

        def check(code, stdin, expected):
            start = time.monotonic()
            result = executor.execute(code, "python", stdin)
            print("wall_ms", round(1000 * (time.monotonic() - start)), "exec_ms", result["execute_time"])
            assert result["status"] in ("ac", "re")
            if result["status"] == "re":
                return "re"
            return "ac" if _outputs_match(result["output"].strip(), expected) else "wa"

        yield check
    finally:
        client.close()


@pytest.mark.parametrize("interface", ["function", "stdio"])
def test_two_sum_baseline(interface, judge):
    view = TWO_SUM["interfaces"][interface]
    sample = view["samples"][1]
    for expr, verdict in [
        ("[0, 1]", "wa"),
        ("next([i,j] for j,b in enumerate(nums) for i,a in enumerate(nums[:j]) if a+b == target)", "ac"),
    ]:
        if interface == "function":
            code = wrap_function_submission(
                f"def two_sum(nums, target):\n    return {expr}\n", "python", TWO_SUM["id"]
            )
        else:
            code = view["starter"] + f"print(json.dumps({expr}))\n"
        assert judge(code, sample["input"], sample["output"]) == verdict


def test_stats_baseline_partial_and_complete(judge):
    original = (EXAMPLES / STATS["id"] / "workspace/src/stats.py").read_text()
    for code, expected in [
        (original, ("re", "ac")),
        (original.replace("sum(values) / len(values)", "0.0"), ("ac", "wa")),
        (original.rstrip() + " if values else 0.0\n", ("ac", "ac")),
    ]:
        program = code + "\nimport json\nprint(mean(json.loads(input())))\n"
        assert (judge(program, "[]", "0.0"), judge(program, "[2, 3]", "2.5")) == expected
