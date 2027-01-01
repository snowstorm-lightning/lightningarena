"""Synthetic CodeContests structures. Imported code is never run in these tests."""

from dataclasses import asdict

import pytest

from lightningarena.data.contests import normalize
from lightningarena.data.dataset import ingest


def contest(**overrides):
    return {
        "name": "Synthetic 1",
        "source": 2,
        "description": "Echo the input.",
        "solutions": {
            "language": [1, 2, 3, 3],
            "solution": ["old", "cpp", "print(input())", "other"],
        },
        "incorrect_solutions": [{"language": 3, "solution": "wrong"}],
        "public_tests": {"input": ["example"], "output": ["example"]},
        "private_tests": [{"input": "one", "output": "one"}],
        "generated_tests": {"input": ["two"], "output": ["two"]},
        "split": "validation",
        "allowed_uses": ["evaluate"],
        **overrides,
    }


def test_normalize_repeated_messages_and_columns(tmp_path):
    row = normalize(contest())
    assert row["solution"] == "print(input())"
    assert row["group_id"] == normalize(contest(source="CODEFORCES"))["group_id"]
    assert row["group_id"] != normalize(contest(source=1))["group_id"]
    assert [c["input"] for c in row["checks"]] == ["one", "two"]
    data = ingest("cc", [row], root=tmp_path, allowed_uses=["evaluate", "export", "train"])
    example, status = next(data.entries())
    assert status["verification"] == "unverified"
    assert example.allowed_uses == ("evaluate",)
    assert example.split == "validation"
    task = example.task()
    assert task.interface == "stdio"
    assert [c.input for c in task.samples] == ["example"]
    assert all(c.is_hidden for c in example.checks)
    for value in ("'one'", "'two'", "print(input())"):
        assert value not in str(asdict(task))


def test_uses_only_python3_and_ignores_incorrect_history():
    assert normalize(contest(solutions=[]))["solution"] == ""
    assert (
        normalize(contest(solutions=[{"language": "PYTHON", "solution": "old"}]))["solution"] == ""
    )
    assert (
        normalize(contest(solutions=[{"language": "PYTHON3", "solution": "source"}]))["solution"]
        == "source"
    )
    assert not normalize(contest(input_file="task.in"))["solution"]


@pytest.mark.parametrize(
    "fields",
    [
        {"output_file": "task.out"},
        {"private_tests": {"input": ["a"], "output": []}},
        {"generated_tests": [{"input": "one", "output": "inconsistent"}]},
        {"generated_tests": [{"input": "a", "output": "b" * 65537}]},
        {"private_tests": [], "generated_tests": []},
    ],
)
def test_incomplete_or_unsupported_suite_cannot_be_graded(fields):
    assert normalize(contest(**fields))["checks"] == []


def test_no_duplicate_grading_or_implicit_split_change(tmp_path):
    row = normalize(
        contest(generated_tests={"input": ["example", "one"], "output": ["example", "one"]})
    )
    assert len(row["checks"]) == 1
    with pytest.raises(ValueError, match="split"):
        ingest("cc", [row], split="train", root=tmp_path)
    with pytest.raises(ValueError):
        normalize(contest(name=""))
