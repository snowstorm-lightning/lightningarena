"""Standalone reader for Arena SFT v1. JSONL requires only Python 3.11+."""

import argparse
import hashlib
import json
import re
from collections.abc import Iterator, Sequence
from pathlib import Path

VERSION = "1.0"
NESTED = ("context", "target", "evidence", "provenance")


class ContractError(ValueError):
    """Reject an incompatible export without echoing training content."""


def _require(valid, reason):
    if not valid:
        raise ContractError(reason)


def _unique(pairs):
    result = dict(pairs)
    _require(len(result) == len(pairs), "Duplicate JSON key")
    return result


def _json(text):
    _require(isinstance(text, str), "Expected JSON text")
    try:
        return json.loads(text, object_pairs_hook=_unique)
    except (ValueError, RecursionError):
        raise ContractError("Invalid JSON or duplicate key") from None


def _fields(obj, required, optional=()):
    _require(
        isinstance(obj, dict) and set(required) <= obj.keys() <= set(required) | set(optional),
        "Missing or unexpected fields",
    )


def _text(value):
    _require(isinstance(value, str) and value.strip() and "\0" not in value, "Invalid text")


def _sha(value):
    _require(isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value), "Invalid SHA-256")


def _ref(obj, kind):
    _fields(obj, ("project", "kind", "id", "version", "digest"))
    _require(obj["project"] == "arena" and obj["kind"] == kind, f"Expected Arena {kind} reference")
    _text(obj["id"])
    _text(obj["version"])
    _sha(obj["digest"])


def _record(row, verified_only):
    _fields(row, ("schema_version", "id", "kind", "group_id", *NESTED))
    _require(row["schema_version"] == VERSION, "Unsupported record version")
    _text(row["id"])
    _text(row["group_id"])
    _require(row["kind"] in ("solution", "repair", "tool_call"), "Unsupported record kind")
    context = row["context"]
    _require(isinstance(context, list) and context, "Empty context")
    for message in context:
        _fields(message, ("role", "content"))
        _require(message["role"] in ("system", "user", "assistant", "tool"), "Unsupported role")
        parts = message["content"]
        _require(isinstance(parts, list) and parts, "Empty message")
        for part in parts:
            _fields(part, ("kind", "text"))
            _require(part["kind"] == "text", "Only text context is supported in v1")
            _text(part["text"])
    target = row["target"]
    _fields(target, ("kind", "language", "content"))
    _require(target["kind"] in ("code", "patch", "tool_call"), "Unsupported target")
    _require(target["language"] == "python", "Unsupported target language")
    _text(target["content"])

    origin, evidence = row["provenance"], row["evidence"]
    _fields(origin, ("origin", "example_ref"), ("candidate_ref", "episode_ref"))
    _require(
        origin["origin"] in ("reference", "derived", "model", "human", "scripted", "mock"),
        "Unknown origin",
    )
    _fields(evidence, ("verification", "verdict"), ("evaluation_ref",))
    state = evidence["verification"]
    _require(
        state in ("verified", "unverified", "partial", "unverifiable", "failed", "inconclusive"),
        "Unknown verification status",
    )
    if state == "verified":
        _require(
            evidence["verdict"] == "ac"
            and "evaluation_ref" in evidence
            and "candidate_ref" in origin,
            "Incomplete verification evidence",
        )
    else:
        _require(not verified_only and evidence["verdict"] is None, "Unexpected unverified record")
    for owner, kind in (
        (origin, "example"),
        (origin, "candidate"),
        (origin, "episode"),
        (evidence, "evaluation"),
    ):
        key = kind + "_ref"
        if key in owner:
            _ref(owner[key], kind)
    return {"id": row["id"], "context": context, "target": target}


def _check_file(path):
    _require(not path.is_symlink() and path.is_file(), "Expected a regular file")


def _manifest(root, allow_unverified):
    path = root / "manifest.json"
    _check_file(path)
    manifest = _json(path.read_text(encoding="utf-8"))
    _fields(
        manifest,
        ("schema_version", "dataset", "purpose", "split", "verified_only", "files", "rows"),
    )
    _require(manifest["schema_version"] == VERSION, "Unsupported manifest version")
    _ref(manifest["dataset"], "dataset")
    _require(manifest["purpose"] == "sft" and manifest["split"] == "train", "Expected SFT train")
    verified = manifest["verified_only"]
    _require(isinstance(verified, bool), "Invalid verification policy")
    _require(verified or allow_unverified is True, "Unverified exports require explicit opt-in")
    files = manifest["files"]
    _require(isinstance(files, list) and files, "Empty release")
    seen = set()
    total = 0
    for info in files:
        _fields(info, ("path", "rows", "sha256"))
        name = info["path"]
        _text(name)
        _require(re.fullmatch(r"train-[0-9]{5,}\.(jsonl|parquet)", name), "Invalid shard path")
        _require(name not in seen, "Duplicate shard")
        seen.add(name)
        rows = info["rows"]
        _require(
            isinstance(rows, int) and not isinstance(rows, bool) and rows > 0, "Invalid shard count"
        )
        total += rows
        _sha(info["sha256"])
    rows = manifest["rows"]
    _require(
        isinstance(rows, int) and not isinstance(rows, bool) and total == rows,
        "Invalid total count",
    )
    return manifest


def _rows(stream, suffix):
    if suffix == ".jsonl":
        for line in stream:
            yield _json(line.decode("utf-8"))
        return
    try:
        import pyarrow.parquet as pq
    except ImportError:
        raise ContractError("Parquet requires pyarrow") from None
    parquet = pq.ParquetFile(stream)
    columns = parquet.schema_arrow.names
    _require(len(set(columns)) == len(columns), "Duplicate Parquet column")
    for batch in parquet.iter_batches(batch_size=512):
        for row in batch.to_pylist():
            for key in NESTED:
                row[key] = _json(row.get(key))
            yield row


def _scan(root, manifest):
    ids = set()
    for info in manifest["files"]:
        path = root / info["path"]
        _check_file(path)
        count = 0
        with path.open("rb") as stream:
            actual = hashlib.file_digest(stream, "sha256").hexdigest()
            _require(actual == info["sha256"], "Shard checksum mismatch")
            stream.seek(0)
            for row in _rows(stream, path.suffix):
                record = _record(row, manifest["verified_only"])
                _require(record["id"] not in ids, "Duplicate record ID")
                ids.add(record["id"])
                count += 1
                yield record
        _require(count == info["rows"], "Incorrect shard row count")


def iter_records(directory: str | Path, *, allow_unverified: bool = False) -> Iterator[dict]:
    """Preflight the whole immutable release before yielding any learning target."""
    root = Path(directory)
    manifest = _manifest(root, allow_unverified)
    for _ in _scan(root, manifest):
        pass
    yield from _scan(root, manifest)


def validate_supervision(
    input_ids: Sequence[int],
    labels: Sequence[int],
    *,
    target_start: int,
    target_tokens: int,
    ignore_index: int = -100,
) -> None:
    """Check one unshifted causal-LM example before packing. Use pre-truncation span lengths."""
    end = target_start + target_tokens
    _require(
        0 < target_start < end <= len(input_ids) == len(labels),
        "Missing context, empty or truncated target, or inconsistent lengths",
    )
    for index, (token, label) in enumerate(zip(input_ids, labels, strict=True)):
        if target_start <= index < end:
            _require(label == token and label != ignore_index, "Incorrect target supervision")
        else:
            _require(label == ignore_index, "Context or padding is supervised")


def main():
    parser = argparse.ArgumentParser(description="Validate an immutable Arena SFT v1 export")
    parser.add_argument("directory", type=Path)
    parser.add_argument("--allow-unverified", action="store_true")
    args = parser.parse_args()
    try:
        manifest = _manifest(args.directory, args.allow_unverified)
        count = sum(1 for _ in _scan(args.directory, manifest))
    except ContractError as exc:
        parser.error(str(exc))
    except (OSError, ValueError):
        parser.error("Unreadable manifest or shard")
    print(
        json.dumps(
            {"schema_version": VERSION, "rows": count, "verified_only": manifest["verified_only"]}
        )
    )


if __name__ == "__main__":
    main()
