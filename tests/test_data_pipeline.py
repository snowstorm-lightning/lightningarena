"""Round trips between the SDK, public CLI and a standalone Mind-side reader."""

import asyncio
import json
import os
import secrets
import subprocess
import sys
from dataclasses import asdict
from pathlib import Path

import pytest

from contracts.read_sft import iter_records
from lightningarena import CodingAgent, MockModelClient, RawCodeAgent, run_async
from lightningarena.agents import code_messages
from lightningarena.cli import main
from lightningarena.core import canonical
from lightningarena.data import Dataset, export_sft, ingest, publish, read_relations
from lightningarena.model_clients import ModelError

DOCKER = pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")
GRANTS = ["evaluate", "train", "export"]


def _row(**overrides):
    value = secrets.token_hex(12)
    return {
        "id": "echo",
        "split": "train",
        "group_id": "family1",
        "interface": "stdio",
        "instruction": "Print the input line unchanged.",
        "starter": "# Your code here",
        "solution": "print(input())\n",
        "samples": [{"input": "a", "output": "a"}],
        "checks": [{"input": value, "output": value}],
        **overrides,
    }


def _draft(root, rows, name="source", uses=GRANTS):
    return ingest(name, rows, root=root, license="original-example", allowed_uses=uses)


async def _publish(root, drafts, verify=False, version="v1"):
    return await publish("practice", version, drafts, root=root, verify=verify)


@pytest.mark.parametrize("field", ["id", "instruction", "group_id"])
async def test_reject_overlapping_partitions_atomically(tmp_path, field):
    train = _row()
    test = _row(id="holdout", group_id="family2", instruction="A second prompt", split="test")
    test[field] = train[field]
    if field == "instruction":
        test[field] = "  " + test[field].upper() + "  "
    with pytest.raises(ValueError, match="overlap"):
        await _publish(tmp_path, [_draft(tmp_path, [train]), _draft(tmp_path, [test], "other")])
    assert not (tmp_path / "datasets/practice/v1").exists()


def test_no_visibility_downgrade_and_no_feedback_in_prompt(tmp_path):
    row = _row()
    item = _draft(tmp_path, [row]).get("echo")
    assert item.checks[0].is_hidden
    assert row["solution"] not in str(code_messages(item.task()))
    assert row["checks"][0]["input"] not in canonical(asdict(item.task()))
    other = _draft(tmp_path, [dict(row, split="test")], "test").get("echo")
    assert item.task().fingerprint != other.task().fingerprint
    with pytest.raises(ValueError, match="visibility"):
        _draft(tmp_path, [_row(samples=[{"input": "x", "output": "x", "is_hidden": True}])], "bad")
    with pytest.raises(ValueError, match="disjoint"):
        _draft(tmp_path, [_row(samples=row["checks"], checks=row["checks"])], "bad")


def test_mbpp_adapter_preserves_split_and_restrictions(tmp_path):
    row = {
        "task_id": 4,
        "text": "A programming exercise",
        "code": "# example",
        "allowed_uses": ["evaluate"],
        "split": "test",
        "group_id": "task-group",
    }
    options = {"root": tmp_path, "adapter": "mbpp", "allowed_uses": GRANTS}
    with pytest.raises(ValueError, match="split"):
        ingest("mbpp", [row], **options, split="train")
    item = ingest("mbpp", [row], **options).get("mbpp-4")
    assert (item.group_id, item.split, item.allowed_uses) == ("task-group", "test", ("evaluate",))


async def test_two_oj_views_one_group(tmp_path):
    from backend.scripts.arena_catalog import rows

    drafts = [
        ingest(mode, rows(mode), provider="oj", revision="v1", split="regression", root=tmp_path)
        for mode in ("function", "stdio")
    ]
    release = await _publish(tmp_path, drafts)
    assert len(list(release.examples())) == 216
    assert len({row.group_id for row in release.examples()}) == 108
    assert len(read_relations(release.path / "relations.jsonl")) == 216
    assert release.manifest["issues"]["missing_solution"] == 108


async def test_integrity_immutable_version_and_dedup(tmp_path):
    row = _row(verification="verified", verdict="ac")
    draft = _draft(tmp_path, [row, row])
    assert draft.manifest["duplicates"] == 1
    release = await _publish(tmp_path, [draft])
    assert release.manifest["verification"] == {"unverified": 1}
    assert release.manifest["parents"] == [draft.ref.to_dict()]
    with pytest.raises(FileExistsError):
        await _publish(tmp_path, [draft])
    with pytest.raises(ValueError):
        await _publish(tmp_path, [release], version="v2")
    with pytest.raises(ValueError, match="eligible"):
        export_sft(release, tmp_path / "empty")
    assert not (tmp_path / "empty").exists()
    (release.path / "examples.jsonl").write_text("")
    with pytest.raises(ValueError, match="digest"):
        list(release.examples())


@pytest.mark.parametrize("allowed", [["export"], ["train"], []])
async def test_permissions_cannot_be_increased_by_export(tmp_path, allowed):
    draft = _draft(tmp_path, [_row(allowed_uses=allowed)])
    item = draft.get("echo")
    with pytest.raises(ValueError, match="authorized"):
        item.evaluator()
    release = await _publish(tmp_path, [draft])
    with pytest.raises(PermissionError):
        export_sft(release, tmp_path / "export", allow_unverified=True)
    assert not (tmp_path / "export").exists()


async def test_parallel_verification_is_bounded_and_ordered(tmp_path, monkeypatch):
    active = peak = 0

    async def grade(example):
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        await asyncio.sleep(0.001 if example.id == "row0" else 0)
        active -= 1
        return {"verification": "inconclusive"}

    monkeypatch.setattr("lightningarena.data.dataset.verify_reference", grade)
    rows = [_row(id=f"row{n}", instruction=f"Prompt {n}") for n in range(5)]
    draft = _draft(tmp_path, rows)
    with pytest.raises(ValueError, match="positive"):
        await publish("parallel", "v1", [draft], root=tmp_path, verify=True, jobs=0)
    result = await publish("parallel", "v1", [draft], root=tmp_path, verify=True, jobs=2)
    assert peak == 2 and active == 0
    assert [x.id for x in result.examples()] == [r["id"] for r in rows]
    assert result.manifest["verification"] == {"inconclusive": 5}


async def test_combining_source_mirrors_keeps_one_record_and_checks_grants(tmp_path):
    row = _row()
    a = _draft(tmp_path, [row], "a")
    b = _draft(tmp_path, [row], "b")
    result = await _publish(tmp_path, [a, b])
    assert result.manifest["duplicates"] == result.manifest["rows"] == 1
    c = _draft(tmp_path, [row], "restricted", ["evaluate"])
    with pytest.raises(ValueError, match="conflicting permissions"):
        await _publish(tmp_path, [a, c], version="v2")
    assert not (tmp_path / "datasets/practice/v2").exists()


@pytest.mark.parametrize("format", ["jsonl", "parquet"])
async def test_unverified_opt_in_shards_and_standalone_consumer(tmp_path, format):
    if format == "parquet":
        pytest.importorskip("pyarrow")
    rows = [_row(), _row(id="second", instruction="Echo text using Python.")]
    test = _row(split="test", group_id="test", id="held-out", instruction="Separate test task")
    release = await _publish(tmp_path, [_draft(tmp_path, [*rows, test])])
    dest = tmp_path / "sft"
    manifest = export_sft(release, dest, format=format, shard_size=1, allow_unverified=True)
    assert len(manifest["files"]) == manifest["rows"] == 2
    records = list(iter_records(dest, allow_unverified=True))
    assert all(r["target"]["content"] == rows[0]["solution"] for r in records)
    assert "Separate test task" not in str(records)
    for r, item in zip(records, release.examples(), strict=False):
        assert r["context"][1]["content"][0]["text"] == code_messages(item.task())[1]["content"]
        assert item.checks[0].input not in str(r)
    with pytest.raises(FileExistsError):
        export_sft(release, dest, allow_unverified=True)


def test_import_and_publish_cli(tmp_path, capsys, monkeypatch):
    row = _row()
    monkeypatch.setenv("ARENA_DATA_HOME", str(tmp_path))
    path = tmp_path / "raw.jsonl"
    path.write_text(canonical(row) + "\n")
    assert main(["data", "import", "local", str(path)]) == 0
    assert main(["data", "publish", "demo", "v1", str(tmp_path / "imports/local")]) == 0
    release = str(tmp_path / "datasets/demo/v1")
    for args in (["list"], ["inspect", release], ["validate", release]):
        assert main(["data", *args]) == 0
    with pytest.raises(SystemExit):
        main(["data", "export", release, str(tmp_path / "export"), "--allow-unverified"])
    with pytest.raises(SystemExit):
        main(
            [
                "run",
                "echo",
                "--release",
                release,
                "--agent",
                "code",
                "--model",
                "M0",
                "--base-url",
                "http://localhost",
            ]
        )
    out, err = capsys.readouterr()
    assert row["checks"][0]["input"] not in out + err


async def test_raw_agent_single_call(tmp_path):
    item = _draft(tmp_path, [_row()]).get("echo")
    model = MockModelClient([item.solution])
    agent = RawCodeAgent(model)
    agent.reset(item.task())
    action = await agent.act(None)
    assert (action.type, action.args["text"]) == ("write_file", item.solution)
    assert model.requests[0].messages == code_messages(item.task())
    agent = RawCodeAgent(MockModelClient([" "]))
    agent.reset(item.task())
    with pytest.raises(ModelError, match="format"):
        await agent.act(None)


@DOCKER
async def test_real_grading_to_independent_reader(tmp_path):
    row = _row()
    bad = _row(id="bad", instruction="Another problem", solution="print(0)")
    release = await _publish(tmp_path, [_draft(tmp_path, [row, bad])], verify=True)
    assert release.manifest["verification"] == {"verified": 1, "failed": 1}
    target = tmp_path / "sft"
    exported = export_sft(release, target)
    assert exported["rows"] == 1
    payload = (target / "train-00000.jsonl").read_text()
    assert row["checks"][0]["input"] not in payload
    assert json.loads(payload)["evidence"]["verdict"] == "ac"
    reader = Path(__file__).parents[1] / "contracts/read_sft.py"
    output = subprocess.check_output(
        [sys.executable, "-I", "-S", str(reader), str(target)], cwd=tmp_path
    )
    assert json.loads(output)["rows"] == 1
    assert export_sft(release, tmp_path / "other", allow_unverified=True)["rows"] == 1


@DOCKER
async def test_multiturn_repair_and_independent_solution_export(tmp_path):
    row = _row()
    release = await _publish(tmp_path, [_draft(tmp_path, [row])])
    item = release.get("echo")
    actions = [
        {"type": "write_file", "path": "solution.py", "text": "print(42)"},
        {"type": "run_tests"},
        {"type": "write_file", "path": "solution.py", "text": row["solution"]},
        {"type": "finish"},
    ]
    agent = CodingAgent(MockModelClient([{"action": a} for a in actions]))
    result = await run_async(
        item.task(), agent, evaluator=item.evaluator(), output=tmp_path / "runs"
    )
    assert result.reward == 1
    run = tmp_path / "runs" / result.episode_id
    out = tmp_path / "answer"
    export_sft(release, out, runs=[run])
    assert next(iter_records(out))["target"]["content"] == row["solution"]
    with pytest.raises(ValueError):
        export_sft(
            release, tmp_path / "invalid", runs=[run], kind="repair", step=1, allow_unverified=True
        )
    out = tmp_path / "repair"
    export_sft(release, out, runs=[run], kind="repair", step=3, allow_unverified=True)
    record = next(iter_records(out, allow_unverified=True))
    assert json.loads(record["target"]["content"]) == {"action": actions[2]}
    assert row["checks"][0]["input"] not in str(record)
    assert "print(42)" in str(record["context"])

    # Identical wording in a different source group must not inherit this run.
    other = _draft(tmp_path, [dict(row, group_id="another-group")], "another")
    release2 = await _publish(tmp_path, [other], version="v2")
    with pytest.raises(ValueError, match="mismatch"):
        export_sft(release2, tmp_path / "leak", runs=[run])
