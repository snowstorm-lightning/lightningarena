"""Common asynchronous episode control for the SDK, CLI and experiments."""

import asyncio
import time
import uuid
from dataclasses import asdict, dataclass, replace

from lightningarena.agents import CodingAgent
from lightningarena.core import (
    Action,
    Budget,
    BudgetExceededError,
    InfrastructureError,
    InvalidCandidateError,
    InvalidTaskError,
    digest,
)
from lightningarena.environments import Environment
from lightningarena.evaluation.independent import Evaluation, Evaluator
from lightningarena.model_clients import MeteredClient, ModelError
from lightningarena.runtime.async_docker import Runtime
from lightningarena.runtime.docker import DEFAULT_IMAGE
from lightningarena.workspaces import Candidate


@dataclass(frozen=True)
class Result:
    episode_id: str
    episode_status: str
    termination_reason: str
    failure_origin: str | None
    candidate: Candidate | None
    evaluation: Evaluation | None
    steps: int
    tests: int
    calls: int
    tokens: int | None
    estimated_tokens: int
    missing_usage: int
    elapsed: float
    image: str | None
    work_ids: tuple[str, ...]
    evaluation_ids: tuple[str, ...]
    cleanup_failed: bool

    @property
    def reward(self):
        return self.evaluation.reward if self.evaluation else None

    @property
    def evaluation_verdict(self):
        return self.evaluation.verdict if self.evaluation else None

    def summary(self):
        data = asdict(self)
        data.pop("candidate")
        return dict(
            data,
            reward=self.reward,
            evaluation_verdict=self.evaluation_verdict,
            candidate_digest=self.candidate.sha256 if self.candidate else None,
        )


class EpisodeRunner:
    def __init__(
        self,
        task,
        agent,
        *,
        budget=Budget(),
        image=DEFAULT_IMAGE,
        evaluator=None,
        store=None,
        private_dir=".arena/private",
        model_limiter=None,
        container_limiter=None,
        episode_id=None,
        record=None,
    ):
        self.id = episode_id or uuid.uuid4().hex
        self.task = task
        self.agent = agent
        self.budget = budget
        self.runtime = Runtime(image, limiter=container_limiter, episode_id=self.id)
        self.grader = Runtime(
            image, role="evaluation", limiter=container_limiter, episode_id=self.id
        )
        if isinstance(evaluator, Evaluator):
            self.grader = evaluator.runtime
        self.evaluator = evaluator
        self.private_dir = private_dir
        self.record = record
        self.events = []
        self.meter = None
        self.store = store
        self.model_limiter = model_limiter
        self.step_id = 0
        self.result = None

    def emit(self, kind, **payload):
        event = {
            "episode_id": self.id,
            "seq": len(self.events) + 1,
            "kind": kind,
            "step_id": self.step_id,
            "time": time.time(),
            **payload,
        }
        self.events.append(event)
        if self.record:
            self.record.append(event)

    async def interact(self, env):
        obs = await env.reset()
        self.emit("reset", observation=asdict(obs), image=self.runtime.image)
        try:
            self.agent.reset(self.task)
        except Exception:
            raise ModelError("agent_reset") from None
        if isinstance(self.agent, CodingAgent):
            self.meter = MeteredClient(
                self.agent.model,
                self.budget,
                self.emit,
                store=self.store,
                limiter=self.model_limiter,
            )
            self.agent.client = self.meter
        last, repeats = None, 0
        while True:
            previous_calls = self.meter.calls if self.meter else 0
            self.step_id = env.steps + 1
            try:
                action = await self.agent.act(obs)
            except (ModelError, BudgetExceededError):
                raise
            except Exception:
                raise ModelError("agent_exception") from None
            if not isinstance(action, Action):
                raise ModelError("invalid_action")
            self.emit(
                "action",
                action=action.payload(),
                call_id=self.meter.calls
                if self.meter and self.meter.calls > previous_calls
                else None,
            )
            before = env.workspace.version
            try:
                step = await env.step(action)
            except InfrastructureError:
                # Tool writes are atomic in the controller. Do not replay ambiguous mutations.
                self.emit("state_check", before=before, after=env.workspace.version)
                raise
            obs = step.observation
            self.emit("step", **asdict(step))
            if step.terminated:
                return await env.freeze()
            if step.truncated:
                raise BudgetExceededError(step.reason)
            state = digest([action.payload(), obs.version, obs.ok, obs.text])
            repeats = repeats + 1 if state == last else 1
            last = state
            if repeats == self.budget.stall_limit:
                self.emit("stall_warning")
                obs = replace(
                    obs,
                    text=obs.text + "\nRepeated action without progress. Try a different action.",
                )
            elif repeats > self.budget.stall_limit:
                raise BudgetExceededError("stalled")

    async def run(self):
        started = time.monotonic()
        env = None
        candidate = evaluation = origin = None
        status, reason = "failed", "unknown"
        cancelled = None
        try:
            try:
                env = Environment(self.task, self.budget, runtime=self.runtime)
            except (TypeError, ValueError):
                raise InvalidTaskError("Invalid workspace") from None
            try:
                async with asyncio.timeout(self.budget.seconds):
                    candidate = await self.interact(env)
                    self.emit("frozen", sha256=candidate.sha256)
            finally:
                await env.close()
            if self.evaluator is None:
                self.grader.image = self.runtime.image
            evaluator = self.evaluator or Evaluator(
                self.task, runtime=self.grader, private_dir=self.private_dir
            )
            evaluation = await evaluator.evaluate(candidate)
            self.emit("evaluation", **asdict(evaluation))
            status, reason = "completed", "agent_finished"
            if evaluation.reward == 0:
                origin = "candidate"
        except asyncio.CancelledError as exc:
            cancelled = exc
            status, reason, origin = "cancelled", "external_cancel", "external"
        except BudgetExceededError as exc:
            status, reason, origin = "truncated", str(exc), "budget"
        except TimeoutError:
            if candidate is None:
                status, reason, origin = "truncated", "seconds", "budget"
            else:
                reason, origin = "evaluation_timeout", "infrastructure"
        except ModelError as exc:
            reason, origin = str(exc), "model" if isinstance(self.agent, CodingAgent) else "agent"
        except InvalidTaskError:
            reason, origin = "invalid_task", "task"
        except InvalidCandidateError:
            reason, origin = "invalid_candidate", "candidate"
        except (InfrastructureError, OSError):
            reason, origin = "runtime_error", "infrastructure"

        meter = self.meter
        self.result = Result(
            self.id,
            status,
            reason,
            origin,
            candidate,
            evaluation,
            env.steps if env else 0,
            env.tests if env else 0,
            meter.calls if meter else 0,
            meter.measured if meter and meter.calls and not meter.missing else None,
            meter.estimated if meter else 0,
            meter.missing if meter else 0,
            time.monotonic() - started,
            self.runtime.image if self.runtime.image.startswith("sha256:") else None,
            tuple(self.runtime.ids),
            tuple(self.grader.ids),
            self.runtime.cleanup_failed or self.grader.cleanup_failed,
        )
        self.emit("end", result=self.result.summary())
        if self.record:
            self.record.finish(self.result)
        if cancelled is not None:
            raise cancelled
        return self.result
