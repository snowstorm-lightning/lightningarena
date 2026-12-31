import asyncio
import os
from dataclasses import replace

import httpx
import pytest

from lightningarena.agents import (
    CodingAgent,
    FullHistoryContext,
    ScriptedAgent,
    SlidingWindowContext,
)
from lightningarena.core import Budget, InfrastructureError, Observation
from lightningarena.examples import example_agent
from lightningarena.execution import EpisodeRunner
from lightningarena.model_clients import (
    MockModelClient,
    ModelError,
    OpenAICompatibleClient,
    Request,
)
from lightningarena.runtime.async_docker import Runtime
from lightningarena.tasks import load_task

docker_test = pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")


@docker_test
@pytest.mark.parametrize(
    "task_id,interface", [("two-sum", "function"), ("two-sum", "stdio"), ("stats", None)]
)
@pytest.mark.parametrize("strategy", ["scripted", "mock", "single"])
async def test_episode_runner(tmp_path, task_id, interface, strategy):
    task = load_task(task_id, interface)
    agent = example_agent(task, strategy)
    runner = EpisodeRunner(task, agent, private_dir=tmp_path)
    result = await runner.run()
    assert result.reward == 1, (result.termination_reason, result.evaluation_verdict)
    assert result.candidate.restore(task)
    assert set(result.work_ids).isdisjoint(result.evaluation_ids)
    if strategy == "single":
        assert result.calls == 1 and result.tests == 0 and result.steps == 2
    else:
        assert result.calls == (0 if strategy == "scripted" else result.steps)
        results = [e["observation"]["ok"] for e in runner.events if e["kind"] == "step"]
        assert False in results and all(results[-3:])


async def noop_connect(self):
    return self.image


@pytest.mark.parametrize(
    "responses,budget,reason,calls,steps",
    [
        (["bad", {"action": {"type": "list_files"}}], Budget(steps=1), "steps", 2, 1),
        (["bad", "bad"], Budget(), "invalid_response", 2, 0),
        (["bad", "bad"], Budget(calls=1), "calls", 1, 0),
        ([TimeoutError(), TimeoutError()], Budget(), "model_unavailable", 2, 0),
        ([], Budget(tokens=1), "tokens", 0, 0),
        ([{"action": {"type": "list_files"}}] * 4, Budget(stall_limit=2), "stalled", 3, 3),
    ],
)
async def test_attempt_counters(monkeypatch, responses, budget, reason, calls, steps):
    monkeypatch.setattr(Runtime, "connect", noop_connect)
    agent = CodingAgent(MockModelClient(responses))
    result = await EpisodeRunner(load_task("two-sum"), agent, budget=budget).run()
    assert (result.termination_reason, result.calls, result.steps) == (reason, calls, steps)
    assert result.candidate is result.reward is result.tokens is None
    assert result.failure_origin == (
        "model" if reason in {"invalid_response", "model_unavailable"} else "budget"
    )


async def test_policy_and_runtime_failures(monkeypatch):
    async def fail(self):
        raise InfrastructureError("unavailable")

    monkeypatch.setattr(Runtime, "connect", fail)
    runner = EpisodeRunner(load_task("two-sum"), ScriptedAgent([]))
    result = await runner.run()
    assert result.failure_origin == "infrastructure" and result.reward is None


async def test_plan_reset_and_strict_action():
    task = load_task("two-sum")
    client = MockModelClient(
        [{"plan_update": {"current": "inspect"}, "action": {"type": "list_files"}}]
    )
    agent = CodingAgent(client)
    agent.reset(task)
    await agent.act(Observation(True, "ok", "abc", {}))
    assert agent.plan["current"] == "inspect"
    agent.reset(task)
    assert not agent.plan and not agent.history
    with pytest.raises(ValueError):
        agent.parse('{"action":{"type":"finish"},"action":{"type":"list_files"}}')


def test_context_trims_pairs_and_enforces_required_content():
    task = load_task("stats")
    obs = Observation(True, "now", "abc", {})
    history = [({"type": "list_files"}, {"text": "x" * 600})] * 6
    args = (task, obs, history, None, None, 200, 0, False)
    req = SlidingWindowContext(2700).build(*args)
    assert 0 < req.omitted_pairs < len(history)
    assert "now" in req.messages[-1]["content"]
    with pytest.raises(ModelError, match="context_limit"):
        FullHistoryContext(2700).build(*args)
    with pytest.raises(ModelError, match="context_limit"):
        SlidingWindowContext(20).build(*args)


async def test_http_compatible_client_uses_mock_transport():
    def respond(request):
        assert request.url.path == "/v1/chat/completions"
        return httpx.Response(
            200,
            json={
                "model": "fixture",
                "choices": [{"message": {"content": "ok"}}],
                "usage": {"total_tokens": 3},
            },
        )

    client = OpenAICompatibleClient(
        "https://example.invalid/v1", "fixture", transport=httpx.MockTransport(respond)
    )
    assert (await client.generate(Request((), 10))).tokens == 3
