import asyncio
import json
import os
from dataclasses import asdict, fields
from pathlib import Path

import pytest

from lightningarena.agents import CodingAgent, RawCodeAgent, SingleShotAgent
from lightningarena.core import Budget, InfrastructureError
from lightningarena.examples import TWO_SUM, example_agent
from lightningarena.model_clients import Response
from lightningarena.runtime.async_docker import Runtime
from lightningarena.sdk import run_async
from lightningarena.session import Session, run_batch
from lightningarena.tasks import Task, load_task
from lightningarena.trajectories import read_run

LIST_FILES = Response('{"action":{"type":"list_files"}}', tokens=17, policy_version="M0")
CONTRACTS = Path(__file__).resolve().parents[1] / "contracts"
docker_test = pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")


@pytest.fixture
def no_container(monkeypatch):
    """Only exercise controller actions. Never run code outside of Docker."""

    async def connect(self):
        return self.image

    monkeypatch.setattr(Runtime, "connect", connect)


async def test_external_retry_meter_and_trace(tmp_path, no_container):
    task = load_task("two-sum")
    async with Session(task, output=tmp_path, budget=Budget(steps=1)) as session:
        first = (await session.start()).request
        wire = json.loads(json.dumps(first.to_dict()))
        assert wire["request_id"] == first.request_id
        assert wire["request"]["messages"][0]["role"] == "system"
        assert (first.call_id, first.step_id) == (1, 1)
        with pytest.raises(RuntimeError):
            await session.start()
        with pytest.raises(ValueError):
            await session.advance("another-episode:1", LIST_FILES)
        with pytest.raises(TypeError):
            await session.advance(first.request_id, {})
        assert (await session.current()).request == first
        second = (await session.advance(first.request_id, Response("bad-json", tokens=4))).request
        assert (second.call_id, second.step_id) == (2, 1)
        with pytest.raises(ValueError):
            await session.advance(first.request_id, LIST_FILES)
        end = await session.advance(second.request_id, LIST_FILES)
        assert end.done and end.request is None and end.result.tokens == 21
        assert end.result.termination_reason == "steps"
        assert end.result.steps == 1 and end.result.calls == 2
        with pytest.raises(ValueError):
            await session.advance(second.request_id, LIST_FILES)
        assert (await session.current()).result == end.result

    manifest, events, summary = read_run(tmp_path / first.episode_id)
    assert manifest["strategy"]["model"] == "external"
    assert summary["reward"] is None and summary["failure_origin"] == "budget"
    assert "bad-json" not in str(events)
    results = [e for e in events if e["kind"] == "model_result"]
    assert results[1]["policy_version"] == "M0"
    assert [e["call_id"] for e in events if e["kind"] == "action"] == [2]


async def test_wire_fixtures_follow_real_single_turn_prompt(no_container):
    def read(path):
        return json.loads((CONTRACTS / path).read_text())

    request = read("examples/session-v1/request.json")
    response = read("examples/session-v1/response.json")
    for kind, payload in (("request", request), ("response", response)):
        schema = read(f"session-{kind}.v1.schema.json")
        assert set(payload) == set(schema["required"]) == set(schema["properties"])
        nested = schema["properties"][kind]["properties"]
        assert set(nested) == set(payload[kind])
        assert schema["properties"]["schema_version"]["const"] == payload["schema_version"]
    assert {f.name for f in fields(Response)} == set(response["response"])
    assert request["request_id"] == response["request_id"]
    assert request["request_id"] == f'{request["episode_id"]}:{request["call_id"]}'

    task = Task(
        id="increment",
        version="1",
        kind="algorithm",
        instructions="Return n + 1.",
        files=(("solution.py", ""),),
        submit=("solution.py",),
        interface="function",
        signature="def inc(n):",
    )
    # Stop after the controller writes the answer, without running any fixture code.
    async with Session(
        task,
        RawCodeAgent(None, max_tokens=128),
        model="fixture",
        budget=Budget(steps=1),
        output=None,
    ) as session:
        p = (await session.start()).request
        assert p.to_dict() == dict(request, episode_id=p.episode_id, request_id=p.request_id)
        reply = dict(response, request_id=p.request_id)
        for invalid in [
            response,
            dict(reply, schema_version="2.0"),
            dict(reply, unknown=True),
            dict(reply, response={}),
            dict(reply, response={"text": "ok", "tokens": -1}),
            dict(reply, response={"text": "ok", "unapproved": "omit"}),
        ]:
            with pytest.raises(ValueError):
                await session.advance_dict(invalid)
        state = await session.advance_dict(reply)
        assert state.done and state.result.calls == state.result.steps == 1
        assert state.result.termination_reason == "steps"


@pytest.mark.parametrize(
    "budget,reply,reason",
    [
        (Budget(calls=1), Response("invalid"), "calls"),
        (Budget(tokens=5000), Response(LIST_FILES.text, tokens=5001), "tokens"),
        (Budget(tokens=1), None, "tokens"),
    ],
)
async def test_external_budget(no_container, budget, reply, reason):
    async with Session(load_task("two-sum"), budget=budget, output=None) as session:
        state = await session.start()
        if reply:
            state = await session.advance(state.request.request_id, reply)
        assert state.done and state.result.termination_reason == reason
        assert state.result.steps == 0 and state.result.reward is None


async def test_fail_and_retry(no_container):
    async with Session(load_task("two-sum"), output=None) as session:
        first = (await session.start()).request
        retry = (await session.fail(first.request_id, retryable=True)).request
        assert retry.call_id == 2 and retry.request == first.request
        state = await session.fail(retry.request_id, retryable=True)
        assert state.result.failure_origin == "model"
        assert state.result.termination_reason == "model_unavailable"
        assert state.result.calls == state.result.missing_usage == 2


async def test_no_inference_on_environment_failure(monkeypatch, tmp_path):
    async def unavailable(self):
        raise InfrastructureError("unavailable")

    monkeypatch.setattr(Runtime, "connect", unavailable)
    async with Session(load_task("stats"), output=tmp_path) as session:
        end = await session.start()
        assert end.done and end.result.calls == 0
        assert end.result.failure_origin == "infrastructure" and end.result.reward is None


async def test_timeout_while_waiting_for_external_reply(no_container):
    async with Session(load_task("two-sum"), budget=Budget(seconds=0.05), output=None) as session:
        pending = (await session.start()).request
        await asyncio.sleep(0.08)
        end = await session.advance(pending.request_id, LIST_FILES)
        assert end.done and end.result.termination_reason == "seconds"
        assert end.result.steps == 0 and end.result.calls == 1


async def test_concurrent_redelivery_cannot_apply_twice(no_container, tmp_path):
    async with Session(load_task("two-sum"), output=tmp_path) as session:
        first = (await session.start()).request
        edit = Response('{"action":{"type":"write_file","path":"solution.py","text":"# edit"}}')
        outcomes = await asyncio.gather(
            session.advance(first.request_id, edit),
            session.advance(first.request_id, edit),
            return_exceptions=True,
        )
        assert sum(isinstance(outcome, ValueError) for outcome in outcomes) == 1
        assert (await session.current()).request.call_id == 2
    _, events, summary = read_run(tmp_path / first.episode_id)
    assert summary["steps"] == 1
    assert [e["kind"] for e in events].count("action") == 1


@pytest.mark.parametrize("count", [True, -1, 1.5])
def test_model_usage_requires_nonnegative_integer(count):
    with pytest.raises(ValueError, match="token count"):
        Response("ok", tokens=count)


async def test_cancel_while_waiting_and_close_twice(tmp_path, no_container):
    limiter = asyncio.Semaphore(1)
    async with Session(load_task("two-sum"), output=tmp_path, model_limiter=limiter) as session:
        first = (await session.start()).request
        assert limiter.locked()
    await session.close()
    assert not limiter.locked()
    assert (await session.current()).result.episode_status == "cancelled"
    assert read_run(tmp_path / first.episode_id)[2]["termination_reason"] == "external_cancel"


@pytest.mark.parametrize("permits", [1, 3])
async def test_ready_batches_without_barrier(tmp_path, no_container, permits):
    limiter = asyncio.Semaphore(permits)
    policy = CodingAgent(None)
    sessions = [
        Session(
            load_task("two-sum"),
            policy,
            output=tmp_path,
            model_limiter=limiter,
            budget=Budget(steps=1),
        )
        for _ in range(5)
    ]
    batches = []

    async def sample(batch):
        batches.append(len(batch))
        return {req.request_id: LIST_FILES for req in reversed(batch)}

    results = await asyncio.wait_for(run_batch(sessions, sample, max_batch_size=2), timeout=3)
    assert len({result.episode_id for result in results}) == 5
    assert max(batches) == min(2, permits)
    assert all(r.steps == 1 and r.calls == 1 for r in results)
    assert policy.model is None and not limiter.locked()


async def test_batch_lazily_limits_sessions_and_routes_failures(no_container):
    started = []

    def sessions():
        for index in range(3):
            started.append(index)
            yield Session(
                load_task("two-sum"), model=f"M{index}", output=None, budget=Budget(steps=1)
            )

    async def sample(batch):
        if any(p.model == "M0" for p in batch):
            assert started == [0, 1]
        return {p.request_id: None if p.model == "M0" else LIST_FILES for p in batch}

    results = await run_batch(sessions(), sample, max_batch_size=2)
    assert [result.failure_origin for result in results] == ["model", "budget", "budget"]


async def test_stalled_sampler_cannot_outlive_every_budget(no_container):
    async def sample(batch):
        await asyncio.sleep(30)

    session = Session(load_task("two-sum"), budget=Budget(seconds=0.05), output=None)
    (result,) = await asyncio.wait_for(run_batch([session], sample), timeout=2)
    assert result.termination_reason == "seconds"
    assert result.calls == 1 and result.steps == 0


async def test_batch_failure_releases_peers(tmp_path, no_container):
    async def sample(batch):
        return {"wrong-id": LIST_FILES}

    sessions = [Session(load_task("two-sum"), output=tmp_path) for _ in range(2)]
    with pytest.raises(ValueError, match="mismatched"):
        await run_batch(sessions, sample)
    records = [read_run(path)[2] for path in tmp_path.iterdir()]
    assert len(records) == 2 and all(r["episode_status"] == "cancelled" for r in records)


@docker_test
@pytest.mark.parametrize("task_id,agent_name", [("two-sum", "single"), ("stats", "mock")])
async def test_drivers_share_decisions_and_verdict(tmp_path, task_id, agent_name):
    task = load_task(task_id)
    options = {"output": tmp_path / "runs", "private_dir": tmp_path / "private"}
    mock = example_agent(task, agent_name)
    direct = await run_async(task, mock, **options)
    policy = SingleShotAgent(None) if agent_name == "single" else CodingAgent(None)
    mock.model.reset()
    async with Session(task, policy, model="mock-v1", **options) as session:
        state = await session.start()
        while not state.done:
            pending = state.request
            reply = await mock.model.generate(pending.request)
            state = await session.advance(pending.request_id, Response(**asdict(reply)))
    external = state.result
    assert external.reward == direct.reward == 1
    assert external.candidate == direct.candidate
    assert external.evaluation == direct.evaluation
    assert external.calls == direct.calls and external.steps == direct.steps
    assert external.missing_usage == direct.missing_usage
    assert set(external.work_ids).isdisjoint(external.evaluation_ids)

    def actions(result):
        _, events, _ = read_run(options["output"] / result.episode_id)
        return [(e["action"], e["call_id"]) for e in events if e["kind"] == "action"]

    assert actions(direct) == actions(external)
    if agent_name == "single":
        assert actions(external)[-1] == ({"type": "finish"}, None)


@docker_test
async def test_batch_drives_raw_code_and_independent_wa(tmp_path):
    task = load_task("two-sum")
    options = {"output": tmp_path / "runs", "private_dir": tmp_path / "private"}
    sessions = [
        Session(task, RawCodeAgent(None), model=name, **options) for name in ("correct", "bad")
    ]

    async def sample(batch):
        return {
            p.request_id: Response(
                TWO_SUM if p.model == "correct" else "def two_sum(nums, target): return []"
            )
            for p in batch
        }

    results = await run_batch(sessions, sample)
    assert [result.evaluation_verdict for result in results] == ["ac", "wa"]
    assert all(r.calls == 1 and r.steps == 2 for r in results)


@docker_test
async def test_close_releases_repository_container(tmp_path):
    limiter = asyncio.Semaphore(1)
    async with Session(load_task("stats"), output=tmp_path, container_limiter=limiter) as session:
        pending = (await session.start()).request
        assert limiter.locked()
    result = (await session.current()).result
    assert result.episode_id == pending.episode_id
    assert result.work_ids and not result.cleanup_failed and not limiter.locked()
    assert result.episode_status == "cancelled"
