import os
from dataclasses import asdict, replace

import pytest

from lightningarena.core import Action, InfrastructureError, InvalidTaskError
from lightningarena.data.mbpp import normalize
from lightningarena.environments import Environment
from lightningarena.evaluation.algorithm import Case
from lightningarena.evaluation.independent import Evaluator, algorithm_matches
from lightningarena.tasks import Task, load_task
from lightningarena.workspaces import freeze

docker_test = pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")


def example(**values):
    return {
        "task_id": 12,
        "text": "Return x unchanged.",
        "code": "def echo(x):\n    return x",
        "test_list": ["assert echo(1) == 1", "assert echo(2) == 2"],
        **values,
    }


def task(interface="function"):
    return Task(
        id="custom",
        version="1",
        kind="algorithm",
        instructions="Return the input unchanged.",
        files=(("solution.py", ""),),
        submit=("solution.py",),
        interface=interface,
        signature="def echo(x)" if interface == "function" else None,
    )


def test_mbpp_full_and_sanitized_are_groupable_by_same_id():
    full = normalize(example())
    sanitized = normalize(example(text="", prompt="Return x unchanged.", test_imports=[]))
    assert full == sanitized
    assert full["id"] == "mbpp-12"
    assert full["signature"] == "def echo(x)"
    assert full["starter"] == "def echo(x):\n    pass\n"
    assert full["samples"] == [{"input": "1", "output": "1"}]
    assert full["checks"] == [{"input": "2", "output": "2"}]
    assert full["solution"] == example()["code"]


def test_mbpp_arguments_and_literals():
    row = example(
        code="def combine(a, b): return [a,b]",
        test_list=[
            "assert combine('001', -2) == ['001', -2]",
            "assert combine(False, None) == [False, None]",
        ],
        challenge_test_list=["assert combine(0.5, {'k': [1]}) == [0.5, {'k': [1]}]"],
    )
    result = normalize(row)
    assert result["samples"] == [{"input": '"001"\n-2', "output": '["001", -2]'}]
    assert result["checks"] == [
        {"input": "false\nnull", "output": "[false, null]"},
        {"input": '0.5\n{"k": [1]}', "output": '[0.5, {"k": [1]}]'},
    ]


@pytest.mark.parametrize(
    "extra",
    [
        "assert echo(3) == factory()",
        "assert echo((1, 2)) == [1, 2]",
        "assert echo({'args': 3}) == 3",
        "assert echo(3) == 3 == 3",
        "assert echo(1) == 9",
        "assert other(3) == 3",
        "assert echo(1, 2) == 1",
        "assert abs(echo(2) - 2) < 0.01",
        "assert echo(1) == 1\nother()",
        "not valid python text",
    ],
)
def test_unsupported_assert_does_not_silently_reduce_suite(extra):
    row = normalize(example(challenge_test_list=[extra]))
    assert row["checks"] == row["samples"] == []
    assert row["solution"] == example()["code"]


def test_import_never_executes_source_setup_or_assertion(tmp_path):
    path = tmp_path / "unsafe"
    statement = f"open({str(path)!r}, 'w')"
    source = statement + "\n" + example()["code"]
    assert normalize(example(code=source))["checks"]
    assert not normalize(example(test_setup_code=statement))["checks"]
    assert not normalize(example(challenge_test_list=[f"assert echo({statement}) == 0"]))["checks"]
    assert not path.exists()


def test_no_duplicate_checks_and_invalid_identifier():
    assert not normalize(example(test_list=["assert echo(1)==1"] * 2))["checks"]
    with pytest.raises(ValueError):
        normalize(example(task_id="../1"))
    row = normalize(example(group_id="family", split="test", allowed_uses=["evaluate"]))
    assert row["group_id"] == "family" and row["split"] == "test"
    assert row["allowed_uses"] == ["evaluate"]


def test_hidden_case_is_rejected_before_any_agent_reads_a_task():
    with pytest.raises(InvalidTaskError, match="Private checks"):
        replace(task(), samples=(Case("", "", True),))


@pytest.mark.parametrize(
    "actual,expected,correct",
    [
        ("42", "42", True),
        ("4.5000", "4.5", True),
        ('"answer"', "answer", True),
        ('"answer"', '"other"', False),
        ("null", "null", True),
        ('{"a": 1}', '{"a":true}', False),
        ("[true, 0]", "[1, 0]", False),
        ("false", "0", False),
        ("abc\ndef", "abc\ndef", True),
    ],
)
def test_comparison(actual, expected, correct):
    assert algorithm_matches(task(), actual, expected) is correct


def test_two_sum_still_requires_integer_indices():
    for interface in ("function", "stdio"):
        pair = load_task("two-sum", interface)
        assert algorithm_matches(pair, "[0, 1]", "[0,1]")
        assert not algorithm_matches(pair, "[0.0,1]", "[0,1]")
        assert not algorithm_matches(pair, "[0,true]", "[0,1]")


class FakeRuntime:
    def __init__(self, status="ac"):
        self.status = status
        self.closed = False
        self.invocations = []

    async def once(self, execute, code, language, stdin, timeout):
        self.invocations.append((code, stdin))
        return {"status": self.status, "output": stdin}

    async def close(self):
        self.closed = True


async def test_only_stdin_crosses_the_evaluation_boundary():
    public = task()
    candidate = freeze(public, {"solution.py": example()["code"]})
    runtime = FakeRuntime()
    checks = [Case("input-only", "expected-only", True)]
    result = await Evaluator(public, runtime=runtime, cases=checks).evaluate(candidate)
    assert result.verdict == "wa"
    assert runtime.closed and len(runtime.invocations) == 1
    assert "expected-only" not in repr(runtime.invocations)
    assert "input-only" not in repr(asdict(result))
    assert "expected-only" not in repr(asdict(result))
    failed = FakeRuntime("se")
    with pytest.raises(InfrastructureError):
        await Evaluator(public, runtime=failed, cases=checks).evaluate(candidate)
    assert failed.closed


async def test_absent_samples_and_missing_signature_do_not_report_success():
    public = task()
    env = Environment(public, runtime=FakeRuntime())
    observation = await env._test(Action("run_tests"))
    assert not observation.ok
    with pytest.raises(InvalidTaskError):
        Evaluator(public, cases=[])
    invalid = replace(public, signature=None)
    with pytest.raises(InvalidTaskError):
        await Evaluator(invalid, runtime=FakeRuntime(), cases=[Case("", "")]).evaluate(
            freeze(invalid, {"solution.py": ""})
        )


@docker_test
async def test_imported_function_roundtrip_in_docker():
    record = normalize(
        example(
            test_list=[
                "assert echo(17) == 17",
                "assert echo('00012') == '00012'",
                "assert echo([True, 1]) == [True, 1]",
            ]
        )
    )
    public = replace(
        task(),
        id=record["id"],
        signature=record["signature"],
        samples=tuple(Case(**item) for item in record["samples"]),
    )
    private = tuple(Case(**item, is_hidden=True) for item in record["checks"])
    env = Environment(public)
    try:
        await env.reset()
        edit = Action("write_file", {"path": "solution.py", "text": record["solution"]})
        assert (await env.step(edit)).observation.ok
        assert (await env.step(Action("run_tests"))).observation.ok
        await env.step(Action("finish"))
        candidate = await env.freeze()
    finally:
        await env.close()
    grader = Evaluator(public, cases=private, version="mbpp-tests-v1")
    assert (await grader.evaluate(candidate)).verdict == "ac"
    assert set(env.runtime.ids).isdisjoint(grader.runtime.ids)


@docker_test
async def test_text_stdio_and_public_only_answer_is_wrong_in_docker():
    public = task("stdio")
    check = Case("north\nsouth\n", "north\nsouth", True)
    for source, expected in [
        ("import sys; print(sys.stdin.read())", "ac"),
        ("print('a different line')", "wa"),
    ]:
        candidate = freeze(public, {"solution.py": source})
        result = await Evaluator(public, cases=[check], version="stdio-v1").evaluate(candidate)
        assert result.verdict == expected
