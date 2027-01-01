import json
import os
from dataclasses import asdict

import pytest

from lightningarena.cli import main
from lightningarena.data.dataset import Dataset, publish, verify_reference
from lightningarena.data.export import export_sft
from lightningarena.data.humaneval import normalize
from lightningarena.data.records import Example, RawRecord


def row(**overrides):
    return {
        "task_id": "HumanEval/42",
        "entry_point": "echo",
        "prompt": 'def echo(x):\n    """Return x unchanged."""\n',
        "canonical_solution": "    return x  # reference-only\n",
        "test": (
            'METADATA = {"name": "test"}\n'
            "def check(candidate):\n"
            "    assert candidate('synthetic-probe') == 'synthetic-probe'\n"
            "    assert candidate(123) == 123\n"
        ),
        **overrides,
    }


def example(record, split="test"):
    source = RawRecord("github", "owner/repo", "rev", record["source_id"], "a" * 64, "fixture")
    return Example.from_row(
        record, source, split=split, allowed_uses=["evaluate", "external_model", "train", "export"]
    )


def test_reference_and_assertions_stay_out_of_prompt():
    raw = row()
    normalized = normalize(raw)
    item = example(normalized)
    assert item.solution == raw["prompt"] + raw["canonical_solution"]
    assert item.signature == "def echo(x)"
    assert item.instruction == raw["prompt"]
    assert item.ready and len(item.checks) == 2
    assert not item.samples and all(case.is_hidden for case in item.checks)
    public = repr(asdict(item.task()))
    for marker in ("reference-only", "synthetic-probe", "check(candidate)"):
        assert marker not in public


def test_humaneval_is_always_holdout_even_with_conflicting_metadata():
    record = normalize(row(split="train", group_id="unrelated"))
    assert record["split"] == "test"
    assert record["id"] == record["group_id"] == "humaneval-42"
    assert normalize(row(task_id="HumanEval/042"))["group_id"] == record["group_id"]
    assert record["source_id"] == "HumanEval/42"
    assert set(example(record).allowed_uses) == {"evaluate", "external_model"}
    assert example(normalize(row(allowed_uses=["train", "export"]))).allowed_uses == ()
    with pytest.raises(ValueError, match="split"):
        example(record, "train")
    with pytest.raises(ValueError, match="Invalid HumanEval"):
        normalize(row(task_id="HumanEval/../42"))


@pytest.mark.parametrize(
    "changes",
    [
        {"entry_point": "typo"},
        {"test": "def check(candidate):\n    assert candidate(1)"},
        {"test": "def check(other):\n    assert other(1) == 1"},
        {"test": "def check(candidate):\n    assert other(1) == 1"},
        {"test": row()["test"] + "    assert candidate([1,2]) == (1,2)\n"},
        {"test": row()["test"] + "    assert 0 < candidate(1) < 2\n"},
        {"test": row()["test"] + "    for x in range(3): assert candidate(x) == x\n"},
    ],
)
def test_unsupported_suite_never_becomes_partially_verified(changes):
    item = example(normalize(row(**changes)))
    assert item.solution and item.split == "test"
    assert not item.ready and not item.checks


def test_import_performs_no_external_io(tmp_path):
    sentinel = tmp_path / "marker"
    effect = f"open({str(sentinel)!r}, 'w')"
    assert not normalize(row(test=effect + "\n" + row()["test"]))["checks"]
    assert normalize(row(canonical_solution=f"    return {effect}\n"))["checks"]
    assert not sentinel.exists()


async def test_import_cli_and_publication_never_grant_training(tmp_path, capsys):
    path = tmp_path / "fixture.jsonl"
    path.write_text(json.dumps(row()) + "\n", encoding="utf-8")
    command = [
        "data",
        "import",
        "fixture",
        str(path),
        "--adapter",
        "humaneval",
        "--root",
        str(tmp_path),
        "--split",
        "test",
        "--allow",
        "evaluate",
        "train",
        "export",
    ]
    assert main(command) == 0
    log = capsys.readouterr().out
    assert "synthetic-probe" not in log and "reference-only" not in log
    dataset = Dataset(tmp_path / "imports" / "fixture")
    assert dataset.get("humaneval-42").allowed_uses == ("evaluate",)
    release = await publish("public-benchmark", "v1", [dataset], root=tmp_path)
    with pytest.raises(ValueError, match="No eligible"):
        export_sft(release, tmp_path / "train", allow_unverified=True)
    assert not (tmp_path / "train").exists()


@pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")
async def test_synthetic_humaneval_reference_in_docker():
    answer = example(normalize(row()))
    wrong = example(normalize(row(canonical_solution="    return None\n")))
    assert (await verify_reference(answer))["verification"] == "verified"
    assert (await verify_reference(wrong))["verification"] == "failed"
