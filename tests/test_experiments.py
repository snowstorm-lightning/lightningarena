import asyncio
import io
import os
import wave
from dataclasses import replace

import pytest

from lightningarena.agents import CodingAgent, ScriptedAgent
from lightningarena.artifacts import ArtifactStore, ContentPart
from lightningarena.core import Budget
from lightningarena.evaluation.algorithm import Case
from lightningarena.evaluation.independent import Evaluator
from lightningarena.examples import example_agent
from lightningarena.experiments import Experiment, summarize
from lightningarena.model_clients import MockModelClient
from lightningarena.runtime.async_docker import Runtime
from lightningarena.sdk import run, run_async
from lightningarena.tasks import load_task
from lightningarena.trajectories import EvidenceError, read_run, reevaluate, reexecute, replay

docker_test = pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")


def media():
    wav = io.BytesIO()
    with wave.open(wav, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(1)
        writer.setframerate(8000)
        writer.writeframes(bytes(80))
    yield "audio", "audio/wav", wav.getvalue()
    yield (
        "image",
        "image/png",
        bytes.fromhex(
            "89504e470d0a1a0a0000000d4948445200000001000000010804000000b51c0c02"
            "0000000b4944415478da6364f80f00010501012718e3660000000049454e44ae426082"
        ),
    )
    yield "file", "application/octet-stream", b"public"


async def test_content_authorization_and_replay(tmp_path, monkeypatch):
    async def noop(self):
        return self.image

    monkeypatch.setattr(Runtime, "connect", noop)
    store = ArtifactStore(tmp_path / "store")
    parts = []
    for kind, mime, data in media():
        ref = store.put(io.BytesIO(data), kind, mime, allow={"model", "export", "workspace"})
        assert store.read(ref, "workspace") == data
        parts.append(ContentPart(kind, ref=ref))
    task = replace(load_task("two-sum"), parts=tuple(parts))
    client = MockModelClient([{"action": {"type": "list_files"}}])
    result = await run_async(
        task, CodingAgent(client), store=store, budget=Budget(steps=1), output=tmp_path
    )
    folder = tmp_path / result.episode_id
    assert client.requests[0].parts == task.parts
    request = next(e for e in replay(folder) if e["kind"] == "model_request")
    assert [p["kind"] for p in request["request"]["parts"]] == ["audio", "image", "file"]
    (folder / (parts[0].ref.id + ".bin")).write_bytes(b"changed")
    with pytest.raises(EvidenceError):
        replay(folder)
    client.capabilities = frozenset({"text"})
    unsupported = await run_async(task, CodingAgent(client), store=store, output=tmp_path)
    assert unsupported.termination_reason == "unsupported_modality" and not client.requests
    restricted = store.put(io.BytesIO(b"restricted"), "private", "audio/wav", allow={"workspace"})
    task = replace(task, parts=(ContentPart("audio", ref=restricted),))
    blocked = await run_async(task, CodingAgent(MockModelClient([])), store=store, output=tmp_path)
    assert blocked.calls == 0 and blocked.termination_reason == "artifact_unavailable"
    assert restricted.id not in str(replay(tmp_path / blocked.episode_id))


async def test_sync_nested_loop_error():
    with pytest.raises(RuntimeError, match="run_async"):
        run(None, None)


@docker_test
@pytest.mark.parametrize("task_id", ["stats", "two-sum"])
async def test_three_replays(tmp_path, task_id):
    task = load_task(task_id)
    private = tmp_path / "private"
    result = await run_async(
        task, example_agent(task, "mock"), output=tmp_path, private_dir=private
    )
    folder = tmp_path / result.episode_id
    manifest, events, summary = read_run(folder)
    assert manifest["image"] == result.image
    assert events[-1]["kind"] == "end" and summary["reward"] == 1
    rerun = await reexecute(folder, private_dir=private)
    assert all(v for k, v in rerun.items() if k.endswith("_match") or k.endswith("_matches"))
    assert rerun["result"]["calls"] == 0
    assert (await reevaluate(folder, private_dir=private)) == result.evaluation
    alternate = Evaluator(task, private_dir=private, version="alternate")
    assert (await reevaluate(folder, evaluator=alternate)).version == "alternate"
    assert read_run(folder)[2] == summary
    assert len(list((folder / "evaluations").iterdir())) == 2
    with pytest.raises(EvidenceError):
        await reevaluate(folder, private_dir=tmp_path / "missing")
    (folder / "candidate.json").write_text("{}")
    with pytest.raises(EvidenceError):
        await reevaluate(folder, private_dir=private)


@docker_test
async def test_serial_and_concurrent_comparison(tmp_path):
    task = load_task("two-sum")
    factories = {
        "single": lambda task, seed: example_agent(task, "single"),
        "wrong": lambda task, seed: ScriptedAgent(
            [
                {
                    "type": "write_file",
                    "path": "solution.py",
                    "text": "def two_sum(nums,target): return []",
                },
                {"type": "finish"},
            ]
        ),
        "failed": lambda task, seed: CodingAgent(MockModelClient([])),
    }
    for n in [1, 2]:
        report = await Experiment(max_concurrency=n).run(
            [task], factories, output=tmp_path, private_dir=tmp_path / "private"
        )
        rows = report["attempts"]
        assert summarize(rows + rows) == report["overall"]
        assert report["overall"]["valid"] == 2
        assert report["overall"]["success_per_valid"] == 0.5
        assert report["overall"]["success_per_attempt"] == 1 / 3
        assert report["overall"]["failures"] == {"candidate": 1, "model": 1}


@docker_test
async def test_cancel_one_attempt_preserves_peer(tmp_path):
    task = load_task("stats")
    started = asyncio.Event()

    class Paused(ScriptedAgent):
        async def act(self, observation):
            started.set()
            await asyncio.sleep(30)

    async def launch(agent):
        return await run_async(task, agent, output=tmp_path, private_dir=tmp_path / "private")

    first = asyncio.create_task(launch(Paused([])))
    await asyncio.wait_for(started.wait(), 10)
    other = asyncio.create_task(launch(example_agent(task, "single")))
    first.cancel()
    with pytest.raises(asyncio.CancelledError):
        await first
    assert (await other).reward == 1
    summaries = [read_run(path.parent)[2] for path in tmp_path.glob("*/manifest.json")]
    assert {s["episode_status"] for s in summaries} == {"cancelled", "completed"}
    assert len({s["work_ids"][0] for s in summaries}) == 2


@docker_test
async def test_private_grading_not_exported(tmp_path):
    task = load_task("two-sum", "stdio")
    marker = os.urandom(20).hex()
    grader = Evaluator(task, cases=[Case(marker, "[0,1]", True)])
    agent = ScriptedAgent(
        [
            {"type": "write_file", "path": "solution.py", "text": "print(input())"},
            {"type": "finish"},
        ]
    )
    result = await run_async(task, agent, evaluator=grader, output=tmp_path)
    assert result.evaluation_verdict == "wa"
    assert all(
        marker.encode() not in p.read_bytes() for p in (tmp_path / result.episode_id).iterdir()
    )
