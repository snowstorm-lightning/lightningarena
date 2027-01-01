"""Synthetic repair snapshots. No network, git checkout or host-side execution."""

import argparse
import hashlib
import json
import os
from contextlib import contextmanager
from dataclasses import asdict
from types import SimpleNamespace

import httpx
import pytest

from lightningarena import repository as repo
from lightningarena.agents import ScriptedAgent
from lightningarena.cli import main
from lightningarena.core import InvalidTaskError
from lightningarena.sdk import run_async
from lightningarena.workspaces import freeze


@pytest.fixture
def snapshot(tmp_path):
    base = {
        "main.py": 'if __name__ == "__main__":\n    print(abs(int(input())))\n',
        "test_app.py": "import unittest\n",
    }
    fixed = {"main.py": 'if __name__ == "__main__":\n    print(int(input()))\n'}

    def write(label, files):
        root = tmp_path / label
        root.mkdir()
        for path, text in files.items():
            (root / path).write_bytes(text.encode())
        return {name: hashlib.sha256(value.encode()).hexdigest() for name, value in files.items()}

    def behavior(n):
        return [{"input": str(n), "output": str(n)}]

    manifest = tmp_path / "manifest.json"
    source = {
        "id": "identity",
        "version": "1",
        "repository": "sample/example",
        "issue": 13,
        "pull_request": 17,
        "base_commit": "a" * 40,
        "head_commit": "b" * 40,
        "instructions": "Preserve the input integer, including its sign.",
        "allow_evaluation": True,
        "license": "test-only",
        "files": write("base", base),
        "changes": write("head", fixed),
        "entrypoint": "main",
        "test_module": "test_app",
        "submit": ["main.py"],
        "checks": {"goal": behavior(-137), "regression": behavior(453)},
    }
    manifest.write_text(json.dumps(source))
    return SimpleNamespace(
        path=manifest, source=source, dest=tmp_path / "package", base=base, fixed=fixed
    )


def test_cli_isolates_reference_and_checks(snapshot, capsys):
    parser = argparse.ArgumentParser()
    repo.add_parser(parser.add_subparsers(required=True))
    args = parser.parse_args(["repository", "import", str(snapshot.path), str(snapshot.dest)])
    assert args.handler(args) == 0
    metadata = json.loads(capsys.readouterr().out)
    task, grader = repo.load_repository(snapshot.dest)
    assert metadata == {"id": task.id, "task_digest": task.fingerprint, "status": "unverified"}
    assert task.kind == "repository"
    assert dict(task.files) == snapshot.base
    assert grader.task == task
    public = json.dumps(asdict(task))
    assert snapshot.source["head_commit"] not in public
    assert all(case["input"] not in task.instructions for case in snapshot.source["checks"]["goal"])
    assert not task.accepts("test_app.py")
    assert {p.name for p in (snapshot.dest / "public").iterdir()} == {"task.toml", "workspace"}
    with pytest.raises(FileExistsError):
        repo.import_repository(snapshot.path, snapshot.dest)


@pytest.mark.parametrize("target", ["private/assessment.json", "public/workspace/main.py"])
def test_rejects_tampering(snapshot, target):
    repo.import_repository(snapshot.path, snapshot.dest)
    (snapshot.dest / target).write_text("{}")
    with pytest.raises(InvalidTaskError):
        repo.load_repository(snapshot.dest)


@pytest.mark.parametrize(
    "invalid",
    [
        {"base_commit": "main"},
        {"allow_evaluation": False},
        {"submit": ["test_app.py", "main.py"]},
        {"submit": ["main*"]},
        {"changes": {"../app.py": "f" * 64}},
        {"files": {"main.py": "1" * 64, ".git/config": "2" * 64}},
        {"entrypoint": "not_selected"},
        {"test_module": "unittest --help"},
        {"checks": {}},
    ],
)
def test_invalid_package_leaves_no_partial_data(snapshot, invalid):
    snapshot.path.write_text(json.dumps(snapshot.source | invalid))
    with pytest.raises(InvalidTaskError):
        repo.import_repository(snapshot.path, snapshot.dest)
    assert not snapshot.dest.exists()


def test_reject_symlink(snapshot):
    path = snapshot.path.parent / "head/main.py"
    path.rename(path.with_suffix(".original"))
    path.symlink_to(path.with_suffix(".original"))
    with pytest.raises(InvalidTaskError):
        repo.import_repository(snapshot.path, snapshot.dest)


@pytest.fixture
def github(snapshot, monkeypatch):
    source = snapshot.source
    pr = {
        "body": "Do not expose the repair discussion",
        "number": source["pull_request"],
        "merged": True,
        "base": {"repo": {"full_name": source["repository"]}, "sha": source["base_commit"]},
        "head": {"sha": source["head_commit"]},
    }
    raw = "https://raw.githubusercontent.com/" + source["repository"]
    objects = {
        f"{raw}/{source['base_commit']}/{name}": data.encode()
        for name, data in snapshot.base.items()
    }
    objects[f"{raw}/{source['head_commit']}/main.py"] = snapshot.fixed["main.py"].encode()

    requests = []

    def get(request):
        url = str(request.url)
        requests.append(url)
        if url == "https://api.github.com/repos/sample/example/issues/13":
            return httpx.Response(
                200,
                json={
                    "number": 13,
                    "html_url": "https://github.com/sample/example/issues/13",
                    "body": "Do not expose the issue discussion",
                },
            )
        if url == "https://api.github.com/repos/sample/example/pulls/17":
            return httpx.Response(200, json=pr)
        if url not in objects:
            return httpx.Response(404)
        return httpx.Response(200, content=objects[url])

    @contextmanager
    def stream(method, url, **kwargs):
        with httpx.Client(transport=httpx.MockTransport(get)) as client:
            with client.stream(method, url) as response:
                yield response

    monkeypatch.setattr(httpx, "stream", stream)
    spec = source.copy()
    for field in ("base_commit", "head_commit"):
        spec.pop(field)
    for field in ("files", "changes"):
        spec[field] = list(source[field])
    return SimpleNamespace(pr=pr, spec=spec, requests=requests, objects=objects)


def test_github_snapshot_and_commit_pin(snapshot, github):
    remote = repo.import_repository(snapshot.path, snapshot.dest, github=True)
    local = repo.import_repository(snapshot.path, snapshot.path.parent / "offline")
    assert remote == local
    github.pr["head"]["sha"] = "f" * 40
    with pytest.raises(InvalidTaskError):
        repo.import_repository(snapshot.path, snapshot.path.parent / "bad", github=True)


def test_prepare_for_offline_review(snapshot, github, tmp_path, capsys):
    snapshot.path.write_text(json.dumps(github.spec))
    draft = tmp_path / "draft"
    assert main(["data", "repository", "prepare", str(snapshot.path), str(draft)]) == 0
    assert json.loads(capsys.readouterr().out) == {
        "status": "pending_review",
        "manifest": str(draft / "manifest.json"),
    }
    manifest = draft / "manifest.json"
    assert json.loads(manifest.read_text()) == snapshot.source
    assert github.requests[2:] == list(github.objects)
    assert {p.name for p in draft.iterdir()} == {"base", "head", "manifest.json"}
    before = list(github.requests)
    task = repo.import_repository(manifest, snapshot.dest)
    assert task.instructions == snapshot.source["instructions"]
    assert dict(task.files) == snapshot.base
    assert before == github.requests
    with pytest.raises(FileExistsError):
        repo.prepare_repository(snapshot.path, draft)


@pytest.mark.parametrize("fault", ["permission", "path", "not_merged", "missing_file"])
def test_prepare_rejects_unreviewed_or_incomplete_inputs(snapshot, github, fault):
    if fault == "permission":
        github.spec["allow_evaluation"] = False
    elif fault == "path":
        github.spec["files"].append("../bad.py")
    elif fault == "not_merged":
        github.pr["merged"] = False
    else:
        github.objects.popitem()
    snapshot.path.write_text(json.dumps(github.spec))
    with pytest.raises(InvalidTaskError):
        repo.prepare_repository(snapshot.path, snapshot.dest)
    assert not snapshot.dest.exists()
    if fault in {"permission", "path"}:
        assert not github.requests
    if fault == "not_merged":
        assert len(github.requests) == 2


@pytest.mark.parametrize(
    ("before", "after", "valid"),
    [
        (["wa", "ac"], ["ac", "ac"], True),
        (["ac", "ac"], ["ac", "ac"], False),
        (["wa", "wa"], ["ac", "ac"], False),
        (["wa", "ac"], ["ac", "wa"], False),
        (["tle", "ac"], ["ac", "ac"], False),
    ],
)
async def test_reproduction_gate(snapshot, monkeypatch, before, after, valid):
    repo.import_repository(snapshot.path, snapshot.dest)

    async def verdicts(grader, candidate):
        return after if candidate.changed else before

    monkeypatch.setattr(repo.RepositoryEvaluator, "_verdicts", verdicts)
    result = await repo.verify_repository(snapshot.dest)
    assert result["verified"] is valid
    assert "reference_patch" not in result and "checks" not in result


@pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")
async def test_real_repair_and_clean_evaluation(snapshot, tmp_path):
    repo.import_repository(snapshot.path, snapshot.dest)
    proof = await repo.verify_repository(snapshot.dest)
    assert proof["verified"]
    task, grader = repo.load_repository(snapshot.dest)
    wrong = freeze(task, {**snapshot.base, "main.py": "print(0)\n"})
    assert (await grader.evaluate(wrong)).verdict == "wa"
    task, grader = repo.load_repository(snapshot.dest)
    agent = ScriptedAgent(
        [
            {"type": "write_file", "path": "main.py", "text": snapshot.fixed["main.py"]},
            {"type": "run_tests"},
            {"type": "finish"},
        ]
    )
    result = await run_async(task, agent, evaluator=grader, output=tmp_path / "runs")
    assert result.evaluation_verdict == "ac"
    assert result.evaluation.checks_digest == proof["checks_digest"]
    assert len(result.evaluation_ids) == 2
    assert set(result.evaluation_ids).isdisjoint(result.work_ids)
    assert not result.cleanup_failed
