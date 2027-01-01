"""Test the standalone Mind-side interchange contract, never execute record contents."""

import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from contracts.read_sft import ContractError, iter_records, validate_supervision

CONTRACTS = Path(__file__).parents[1] / "contracts"
EXAMPLE = CONTRACTS / "examples/sft-v1"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.fixture
def row():
    return read_json(EXAMPLE / "train-00000.jsonl")


def shard(path, rows=1):
    return {
        "path": path.name,
        "rows": rows,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }


def release(root, files, **changes):
    manifest = read_json(EXAMPLE / "manifest.json")
    manifest.update(files=files, rows=sum(f["rows"] for f in files))
    manifest.update(changes)
    (root / "manifest.json").write_text(json.dumps(manifest))


def jsonl(root, row, number=0):
    path = root / f"train-{number:05d}.jsonl"
    path.write_text(json.dumps(row) + "\n")
    return shard(path)


def test_independent_reference_reader(tmp_path, row):
    with pytest.raises(ContractError, match="opt-in"):
        list(iter_records(EXAMPLE))
    assert list(iter_records(EXAMPLE, allow_unverified=True)) == [
        {key: row[key] for key in ("id", "context", "target")}
    ]
    reader = shutil.copy(CONTRACTS / "read_sft.py", tmp_path)
    result = subprocess.run(
        [sys.executable, "-I", "-S", reader, EXAMPLE, "--allow-unverified"],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    )
    assert json.loads(result.stdout) == {"schema_version": "1.0", "rows": 1, "verified_only": False}
    assert not result.stderr


def test_verified_preflight_export_is_consumable_without_arena(tmp_path):
    fixture = CONTRACTS / "examples/sft-v1-verified"
    result = subprocess.run(
        [sys.executable, "-I", "-S", CONTRACTS / "read_sft.py", fixture],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=True,
    )
    assert json.loads(result.stdout) == {"schema_version": "1.0", "rows": 1, "verified_only": True}
    (row,) = iter_records(fixture)
    assert set(row) == {"id", "context", "target"}
    assert [m["role"] for m in row["context"]] == ["system", "user"]
    assert row["target"]["kind"] == "code"


@pytest.mark.parametrize(
    "changes",
    [
        {"schema_version": "2.0"},
        {"purpose": "evaluation"},
        {"split": "test"},
        {"verified_only": True},
        {"verified_only": 0},
        {"rows": 2},
        {"rows": True},
        {"other": "unknown"},
    ],
)
def test_invalid_manifest(tmp_path, row, changes):
    release(tmp_path, [jsonl(tmp_path, row)], **changes)
    with pytest.raises(ContractError):
        next(iter_records(tmp_path, allow_unverified=True))


def test_preflight_detects_duplicate_records_or_corrupted_later_shard(tmp_path, row):
    first, second = jsonl(tmp_path, row), jsonl(tmp_path, row, 1)
    release(tmp_path, [first, second])
    with pytest.raises(ContractError, match="Duplicate record"):
        next(iter_records(tmp_path, allow_unverified=True))
    (tmp_path / second["path"]).write_text("")
    with pytest.raises(ContractError, match="checksum"):
        next(iter_records(tmp_path, allow_unverified=True))
    release(tmp_path, [first, first])
    with pytest.raises(ContractError, match="Duplicate shard"):
        next(iter_records(tmp_path, allow_unverified=True))
    release(tmp_path, [dict(first, rows=2)])
    with pytest.raises(ContractError, match="row count"):
        next(iter_records(tmp_path, allow_unverified=True))


def test_unsafe_paths_and_duplicate_keys(tmp_path, row):
    info = jsonl(tmp_path, row)
    path = tmp_path / info["path"]
    release(tmp_path, [dict(info, path="../train-00000.jsonl")])
    with pytest.raises(ContractError, match="path"):
        next(iter_records(tmp_path, allow_unverified=True))
    path.write_text('{"id":"a","id":"b"}\n')
    release(tmp_path, [shard(path)])
    with pytest.raises(ContractError, match="duplicate key"):
        next(iter_records(tmp_path, allow_unverified=True))
    path.unlink()
    path.symlink_to(EXAMPLE / path.name)
    release(tmp_path, [shard(path)])
    with pytest.raises(ContractError, match="regular file"):
        next(iter_records(tmp_path, allow_unverified=True))


def test_verified_export_requires_complete_lineage(tmp_path, row):
    # Synthetic references exercise the wire format without claiming a real evaluation.
    row["evidence"].update(verification="verified", verdict="ac")
    ref = row["provenance"]["example_ref"]
    row["evidence"]["evaluation_ref"] = dict(ref, kind="evaluation")
    release(tmp_path, [jsonl(tmp_path, row)], verified_only=True)
    with pytest.raises(ContractError, match="evidence"):
        next(iter_records(tmp_path))
    row["provenance"]["candidate_ref"] = dict(ref, kind="candidate")
    release(tmp_path, [jsonl(tmp_path, row)], verified_only=True)
    assert next(iter_records(tmp_path))["target"] == row["target"]
    row["provenance"]["candidate_ref"]["digest"] = ""
    release(tmp_path, [jsonl(tmp_path, row)], verified_only=True)
    with pytest.raises(ContractError, match="SHA-256"):
        next(iter_records(tmp_path))


@pytest.mark.parametrize(
    "changes",
    [
        {"schema_version": "2.0"},
        {"context": []},
        {"context": [{"role": "user", "content": [{"kind": "text", "text": "  "}]}]},
        {"target": {"kind": "code", "language": "python", "content": ""}},
        {"evidence": {"verification": "unverified", "verdict": "ac"}},
        {"unexpected": "side channel"},
    ],
)
def test_bad_records(tmp_path, row, changes):
    release(tmp_path, [jsonl(tmp_path, row | changes)])
    with pytest.raises(ContractError):
        next(iter_records(tmp_path, allow_unverified=True))


def test_optional_parquet(tmp_path, row):
    pa = pytest.importorskip("pyarrow")
    import pyarrow.parquet as pq

    data = row.copy()
    for key in ("context", "evidence", "target", "provenance"):
        data[key] = json.dumps(row[key])
    path = tmp_path / "train-00000.parquet"
    pq.write_table(pa.Table.from_pylist([data]), path)
    release(tmp_path, [shard(path)])
    assert list(iter_records(tmp_path, allow_unverified=True)) == list(
        iter_records(EXAMPLE, allow_unverified=True)
    )


def test_training_mask_and_truncation_guard():
    tokens = [1, 2, 3, 0]
    labels = [-100, 2, 3, -100]
    validate_supervision(tokens, labels, target_start=1, target_tokens=2)
    for broken, count in [
        ([1, 2, 3, -100], 2),
        ([-100, -100, -100, -100], 2),
        ([-100, 2, 3, 0], 2),
        (labels, 0),
        (labels, 4),
        (labels[:2], 2),
    ]:
        with pytest.raises(ContractError):
            validate_supervision(tokens, broken, target_start=1, target_tokens=count)
