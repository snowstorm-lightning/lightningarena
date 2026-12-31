"""Versioned local evidence. Only approved task data and structured decisions are recorded."""

import hashlib
import json
import re
import uuid
from dataclasses import asdict
from pathlib import Path

from lightningarena import __version__
from lightningarena.agents import CodingAgent, ScriptedAgent
from lightningarena.core import Budget, canonical, digest
from lightningarena.evaluation.independent import Evaluator
from lightningarena.execution import EpisodeRunner
from lightningarena.runtime.async_docker import Runtime
from lightningarena.tasks import load_task
from lightningarena.workspaces import Candidate


def implementation_digest():
    """Bind a run to SDK sources, even between releases with identical package versions."""
    root = Path(__file__).parent
    return digest(
        {
            str(p.relative_to(root)): _hash(p)
            for p in root.rglob("*.py")
            if "datasets" not in p.parts
        }
    )


class EvidenceError(ValueError):
    pass


def _hash(path):
    if path.is_symlink() or not path.is_file():
        raise EvidenceError("Missing evidence")
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _save(path, data):
    with path.open("x", encoding="utf-8") as file:
        file.write(canonical(data) + "\n")


def _load(path):
    try:
        if path.is_symlink():
            raise EvidenceError("Link not allowed")
        return json.loads(path.read_bytes())
    except (ValueError, OSError):
        raise EvidenceError("Missing or invalid evidence") from None


def strategy(agent):
    info = {"agent": type(agent).__name__}
    if isinstance(agent, CodingAgent):
        info.update(
            model=agent.model.model,
            client=type(agent.model).__name__,
            context=type(agent.context).__name__,
            capacity=agent.context.capacity,
            planning=agent.planning,
            temperature=agent.temperature,
            max_tokens=agent.max_tokens,
            format_retries=agent.format_retries,
        )
    if isinstance(agent, ScriptedAgent):
        info["policy_digest"] = digest(
            [a.payload() if hasattr(a, "payload") else a for a in agent.actions]
        )
    return info


class Recorder:
    def __init__(self, root, episode_id, task, agent, budget, store=None, *, seed=0):
        if not re.fullmatch("[a-zA-Z0-9_-]{1,128}", episode_id):
            raise ValueError("Invalid episode ID")
        self.path = Path(root) / episode_id
        self.path.mkdir(parents=True, exist_ok=False, mode=0o700)
        self.log = self.path / "trajectory.jsonl"
        self.metadata = {
            "protocol": 1,
            "sdk": __version__,
            "implementation": implementation_digest(),
            "runtime": {"cpu": 1, "memory_mb": 256, "pids": 128, "output_bytes": 65536},
            "episode_id": episode_id,
            "task": task.id,
            "task_version": task.version,
            "interface": task.interface,
            "base_commit": task.base_commit,
            "task_digest": task.fingerprint,
            "strategy": strategy(agent),
            "budget": asdict(budget),
            "seed": seed,
            "reward_policy": "binary-v1",
            "submission_policy": "require_finish",
        }
        self.files = []
        refs = {part.ref.id: part.ref for part in task.parts if part.ref}
        self.redacted = False
        for ref in refs.values():
            try:
                if not store:
                    raise PermissionError
                content = store.read(ref, "export")
            except PermissionError:
                self.redacted = True
                continue
            path = self.path / (ref.id + ".bin")
            path.write_bytes(content)
            self.files.append(asdict(ref))
        self.metadata["redacted"] = self.redacted
        self.secrets = tuple(x for x in [getattr(getattr(agent, "model", None), "_key", None)] if x)

    def append(self, event):
        if self.redacted:
            event = {k: event[k] for k in ("seq", "time", "kind", "episode_id", "step_id")}
        text = canonical(event)
        if any(canonical(key)[1:-1] in text for key in self.secrets):
            self.redacted = self.metadata["redacted"] = True
            text = canonical(
                {k: event[k] for k in ("seq", "time", "kind", "episode_id", "step_id")}
            )
        with self.log.open("a", encoding="utf-8") as out:
            out.write(text + "\n")

    def finish(self, result):
        if result.candidate and not self.redacted:
            _save(self.path / "candidate.json", asdict(result.candidate))
        _save(self.path / "result.json", result.summary())
        _save(
            self.path / "artifacts.json",
            {"files": self.files, "candidate": result.summary()["candidate_digest"]},
        )
        self.metadata.update(
            image=result.image, evaluator=result.evaluation.version if result.evaluation else None
        )
        self.metadata["hashes"] = {p.name: _hash(p) for p in self.path.iterdir()}
        _save(self.path / "manifest.json", self.metadata)


def read_run(path):
    try:
        return _read_run(path)
    except (KeyError, TypeError, AttributeError, OSError, json.JSONDecodeError):
        raise EvidenceError("Missing or malformed evidence") from None


def _read_run(path):
    path = Path(path)
    manifest = _load(path / "manifest.json")
    if manifest.get("protocol") != 1:
        raise EvidenceError("Unknown protocol")
    hashes = manifest.get("hashes", {})
    if not {"trajectory.jsonl", "result.json", "artifacts.json"} <= hashes.keys():
        raise EvidenceError("Incomplete evidence")
    for name, expected in hashes.items():
        if not re.fullmatch(r"[\w-]+\.(jsonl?|bin)", name) or _hash(path / name) != expected:
            raise EvidenceError("Evidence digest mismatch")
    for ref in _load(path / "artifacts.json")["files"]:
        if hashes.get(ref["id"] + ".bin") != ref["sha256"]:
            raise EvidenceError("Artifact digest mismatch")
    events = [json.loads(line) for line in (path / "trajectory.jsonl").read_text().splitlines()]
    if (
        not events
        or events[-1]["kind"] != "end"
        or any(
            e["seq"] != seq or e["episode_id"] != manifest["episode_id"]
            for seq, e in enumerate(events, 1)
        )
    ):
        raise EvidenceError("Invalid event order")
    return manifest, events, _load(path / "result.json")


def replay(path):
    """Offline event viewer. No model or Docker client is created."""
    return read_run(path)[1]


def _inputs(path, task, *, same_implementation=True):
    meta, events, result = read_run(path)
    if (
        meta["redacted"]
        or not meta["image"]
        or not re.fullmatch("sha256:[a-f0-9]{64}", meta["image"])
    ):
        raise EvidenceError("Run cannot be reproduced")
    if same_implementation and meta.get("implementation") != implementation_digest():
        raise EvidenceError("SDK implementation mismatch")
    if task is None:
        if meta["task"] not in {"stats", "two-sum"}:
            raise EvidenceError("Supply the original trusted task")
        task = load_task(meta["task"], meta["interface"])
    if task.fingerprint != meta["task_digest"]:
        raise EvidenceError("Task version mismatch")
    return task, meta, events, result


def _original(task, meta, result, private_dir):
    if not (Path(private_dir) / f"{task.fingerprint}.seed").is_file():
        raise EvidenceError("Original private material unavailable")
    grader = Evaluator(
        task, runtime=Runtime(meta["image"], role="evaluation"), private_dir=private_dir
    )
    if result["evaluation"] and (
        grader.checks_digest != result["evaluation"]["checks_digest"]
        or grader.version != meta["evaluator"]
    ):
        raise EvidenceError("Evaluation version mismatch")
    return grader


async def reevaluate(path, *, task=None, private_dir=".arena/private", evaluator=None):
    task, meta, _, result = _inputs(path, task, same_implementation=evaluator is None)
    if "candidate.json" not in meta["hashes"]:
        raise EvidenceError("No frozen candidate")
    data = _load(Path(path) / "candidate.json")
    candidate = Candidate(**{**data, "changed": tuple(data["changed"])})
    if candidate.sha256 != result["candidate_digest"]:
        raise EvidenceError("Candidate digest mismatch")
    grader = evaluator or _original(task, meta, result, private_dir)
    evaluation = await grader.evaluate(candidate)
    target = Path(path) / "evaluations"
    target.mkdir(exist_ok=True, mode=0o700)
    if target.is_symlink():
        raise EvidenceError("Invalid evaluation path")
    _save(
        target / f"{uuid.uuid4().hex}.json",
        {
            "episode_id": meta["episode_id"],
            "image": grader.runtime.image,
            "implementation": implementation_digest(),
            "evaluation": asdict(evaluation),
        },
    )
    return evaluation


def _observations(events):
    return [
        (
            obs["ok"],
            obs["version"],
            re.sub(r"Ran (\d+) tests? in [0-9.]+s", r"Ran \1 tests", obs["text"]),
        )
        for event in events
        if (obs := event.get("observation"))
    ]


async def reexecute(path, *, task=None, private_dir=".arena/private"):
    task, meta, events, result = _inputs(path, task)
    actions = [e["action"] for e in events if e["kind"] == "action"]
    grader = _original(task, meta, result, private_dir) if result["evaluation"] else None
    if result["candidate_digest"] and not grader:
        raise EvidenceError("Original evaluation unavailable")
    runner = EpisodeRunner(
        task,
        ScriptedAgent(actions),
        budget=Budget(**meta["budget"]),
        image=meta["image"],
        evaluator=grader,
        private_dir=private_dir,
    )
    new = await runner.run()
    return {
        "observations_match": _observations(events) == _observations(runner.events),
        "candidate_matches": new.summary()["candidate_digest"] == result["candidate_digest"],
        "verdict_matches": new.evaluation_verdict == result["evaluation_verdict"],
        "termination_matches": new.termination_reason == result["termination_reason"],
        "result": new.summary(),
    }
