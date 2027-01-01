"""Produce SFT v1 from trusted release data or an explicitly selected local run."""

import json
from itertools import islice
from pathlib import Path

from lightningarena.agents import code_messages
from lightningarena.core import canonical, digest
from lightningarena.data.dataset import Dataset, file_hash, new_directory
from lightningarena.data.lineage import ObjectRef
from lightningarena.data.source_formats import write_parquet
from lightningarena.trajectories import read_run
from lightningarena.workspaces import Candidate, freeze


def _context(messages):
    return [
        {"role": msg["role"], "content": [{"kind": "text", "text": msg["content"]}]}
        for msg in messages
    ]


def _check_use(example):
    if example.split != "train" or not {"train", "export"} <= set(example.allowed_uses):
        raise PermissionError("Requires a train example with explicit train and export grants")


def _record(example, messages, kind, target_kind, text, *, provenance, evidence):
    _check_use(example)
    row = {
        "schema_version": "1.0",
        "kind": kind,
        "group_id": example.group_id,
        "context": _context(messages),
        "target": {"kind": target_kind, "language": "python", "content": text},
        "evidence": evidence,
        "provenance": {"example_ref": example.ref.to_dict(), **provenance},
    }
    return {"id": digest(row), **row}


def _verified(example, candidate, evaluation, image):
    task = example.task()
    grader = example.evaluator()
    if (
        not image
        or evaluation.get("verdict") != "ac"
        or evaluation.get("candidate_digest") != candidate.sha256
        or evaluation.get("checks_digest") != grader.checks_digest
        or evaluation.get("version") != grader.version
    ):
        raise ValueError("No matching independent acceptance")
    key = digest([task.fingerprint, image, evaluation])
    ref = ObjectRef("arena", "evaluation", key, grader.version, key)
    candidate_ref = ObjectRef(
        "arena", "candidate", candidate.sha256, task.version, candidate.sha256
    )
    return candidate_ref.to_dict(), {
        "verification": "verified",
        "verdict": "ac",
        "evaluation_ref": ref.to_dict(),
    }


def reference_records(dataset, allow_unverified):
    for example, check in dataset.entries():
        if example.split != "train" or not example.solution.strip():
            continue
        state = check["verification"]
        provenance = {"origin": "reference"}
        if state == "verified":
            task = example.task()
            if check["task_digest"] != task.fingerprint:
                raise ValueError("Verification refers to a different task")
            candidate = freeze(task, {"solution.py": example.solution})
            provenance["candidate_ref"], evidence = _verified(
                example, candidate, check["evaluation"], check["image"]
            )
        elif allow_unverified and state in ("partial", "unverified", "unverifiable"):
            evidence = {"verification": state, "verdict": None}
        else:
            continue
        yield _record(
            example,
            code_messages(example.task()),
            "solution",
            "code",
            example.solution,
            provenance=provenance,
            evidence=evidence,
        )


def _run_record(dataset, run, kind, step):
    meta, events, result = read_run(run)
    if meta["redacted"] or "candidate.json" not in meta["hashes"]:
        raise ValueError("No exportable candidate")
    example = dataset.get(meta["task"])
    _check_use(example)
    task = example.task()
    if meta["task_digest"] != task.fingerprint or result["episode_id"] != meta["episode_id"]:
        raise ValueError("Run task or identity mismatch")
    data = json.loads((Path(run) / "candidate.json").read_bytes())
    candidate = Candidate(**{**data, "changed": tuple(data["changed"])})
    candidate.restore(task)
    if not candidate.source or result["candidate_digest"] != candidate.sha256:
        raise ValueError("Expected a matching frozen Python answer")
    ref, evidence = _verified(example, candidate, result["evaluation"] or {}, meta["image"])
    client = meta["strategy"].get("client")
    provenance = {
        "origin": "mock"
        if client == "MockModelClient"
        else "scripted"
        if not client
        else "derived",
        "episode_ref": ObjectRef(
            "arena", "episode", meta["episode_id"], "1", digest(meta)
        ).to_dict(),
        "candidate_ref": ref,
    }
    if kind == "solution":
        return _record(
            example,
            code_messages(task),
            kind,
            "code",
            candidate.source,
            provenance=provenance,
            evidence=evidence,
        )

    # An accepted candidate does not certify individual decisions. The caller selects
    # one reviewed action. Never teach the complete history or an automatic finish.
    action = next((e for e in events if e["kind"] == "action" and e["step_id"] == step), None)
    if not action or not action.get("call_id") or meta["strategy"]["agent"] == "RawCodeAgent":
        raise ValueError("Select a reviewed model-generated tool step")
    request = next(
        e["request"]
        for e in events
        if e["kind"] == "model_request" and e["call_id"] == action["call_id"]
    )
    if request.get("parts"):
        raise ValueError("SFT v1 accepts text observations only")
    if kind == "repair":
        if action["action"]["type"] not in ("write_file", "edit_file", "apply_patch") or not any(
            e["kind"] == "step" and e["step_id"] < step and not e["observation"]["ok"]
            for e in events
        ):
            raise ValueError("Repair requires a preceding failure and an edit")
    # The action is reconstructed from the parsed tool invocation.
    return _record(
        example,
        request["messages"],
        kind,
        "tool_call",
        canonical({"action": action["action"]}),
        provenance=provenance,
        evidence={"verification": "unverified", "verdict": None},
    )


def export_sft(
    release,
    destination,
    *,
    allow_unverified=False,
    shard_size=1000,
    format="jsonl",
    runs=(),
    kind="solution",
    step=None,
):
    dataset = release if isinstance(release, Dataset) else Dataset(release)
    if dataset.ref.kind != "dataset":
        raise ValueError("Publish an immutable release before exporting")
    if format not in ("jsonl", "parquet") or shard_size < 1:
        raise ValueError("Invalid format or shard size")
    if kind not in ("solution", "repair", "tool_call"):
        raise ValueError("Unknown training target")
    if kind != "solution" and not (runs and step and allow_unverified):
        raise ValueError("Action supervision requires a run, reviewed step and explicit opt-in")
    records = (
        (_run_record(dataset, run, kind, step) for run in runs)
        if runs
        else reference_records(dataset, allow_unverified)
    )
    files = []
    seen = set()
    with new_directory(destination) as path:
        while shard := list(islice(records, shard_size)):
            for row in shard:
                if row["id"] in seen:
                    raise ValueError("Duplicate training record")
                seen.add(row["id"])
            filename = f"train-{len(files):05d}.{format}"
            output = path / filename
            if format == "jsonl":
                with output.open("x", encoding="utf-8") as stream:
                    for row in shard:
                        stream.write(canonical(row) + "\n")
            else:
                for row in shard:
                    for field in ("context", "target", "provenance", "evidence"):
                        row[field] = canonical(row[field])
                write_parquet(output, shard)
            files.append({"path": filename, "sha256": file_hash(output), "rows": len(shard)})
        if not seen:
            raise ValueError("No eligible training records")
        manifest = {
            "schema_version": "1.0",
            "dataset": dataset.ref.to_dict(),
            "purpose": "sft",
            "split": "train",
            "verified_only": not allow_unverified,
            "rows": len(seen),
            "files": files,
        }
        (path / "manifest.json").write_text(canonical(manifest) + "\n", encoding="utf-8")
    return manifest
