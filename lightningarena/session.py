"""Pause the normal episode at model calls so an external driver can batch inference."""

import asyncio
from collections.abc import Awaitable, Callable
from copy import copy, deepcopy
from dataclasses import asdict, dataclass
from itertools import islice

from lightningarena.agents import CodingAgent
from lightningarena.execution import Result
from lightningarena.model_clients import ModelError, Request, Response, TemporaryModelError
from lightningarena.sdk import _create_runner

SESSION_VERSION = "1.0"


@dataclass(frozen=True)
class PendingRequest:
    episode_id: str
    call_id: int
    step_id: int
    model: str
    request: Request

    @property
    def request_id(self) -> str:
        return f"{self.episode_id}:{self.call_id}"

    def to_dict(self) -> dict:
        data = asdict(self)
        for key in ("messages", "parts"):
            data["request"][key] = list(data["request"][key])
        return {"schema_version": SESSION_VERSION, "request_id": self.request_id, **data}


@dataclass(frozen=True)
class SessionState:
    request: PendingRequest | None = None
    result: Result | None = None

    @property
    def done(self) -> bool:
        return self.result is not None


@dataclass(frozen=True)
class _ExternalClient:
    model: str
    capabilities: frozenset[str]
    generate: Callable[[Request], Awaitable[Response]]


class Session:
    """One externally sampled episode. Always close it, preferably with async with.

    start and advance run until the next model request or the final result. The
    original wall-clock budget continues to run while waiting for a response.
    """

    def __init__(self, task, agent=None, *, model="external", capabilities=("text",), **options):
        if agent is not None and not isinstance(agent, CodingAgent):
            raise TypeError("Session expects a CodingAgent")
        if not isinstance(model, str) or not model:
            raise ValueError("A model name is required")
        self.task = task
        self.agent = CodingAgent(None) if agent is None else copy(agent)
        self.agent.context = deepcopy(self.agent.context)
        self.agent.model = _ExternalClient(model, frozenset(capabilities), self._generate)
        self._options = options
        self._runner = None
        self._worker = None
        self._closed = False

    async def __aenter__(self):
        if self._closed:
            raise RuntimeError("Session is closed")
        return self

    async def __aexit__(self, *exc):
        await self.close()

    async def _generate(self, request: Request) -> Response:
        # The original MeteredClient has already authorized the payload and
        # reserved this call. Even format corrections pass through that meter.
        runner = self._runner
        self._reply = asyncio.get_running_loop().create_future()
        self._ready.set_result(
            PendingRequest(
                runner.id, runner.meter.calls, runner.step_id, self.agent.model.model, request
            )
        )
        reply = await self._reply
        if isinstance(reply, ModelError):
            raise reply
        return reply

    async def start(self) -> SessionState:
        if self._closed or self._worker is not None:
            raise RuntimeError("One episode per session")
        self._runner = _create_runner(self.task, self.agent, **self._options)
        self._deadline = asyncio.get_running_loop().time() + self._runner.budget.seconds
        self._ready = asyncio.get_running_loop().create_future()
        self._worker = asyncio.create_task(self._runner.run())
        return await self.current()

    async def current(self) -> SessionState:
        """Inspect the outstanding request or final result without resampling."""
        if self._worker is None:
            raise RuntimeError("Start the session first")
        try:
            while not self._worker.done():
                ready = self._ready
                if not ready.done():
                    await asyncio.wait((ready, self._worker), return_when=asyncio.FIRST_COMPLETED)
                elif self._reply.done():
                    # Timeout/cancellation interrupted generate. Wait for cleanup.
                    await asyncio.wait((self._worker,))
                else:
                    return SessionState(request=ready.result())
        except asyncio.CancelledError:
            await self.close()
            raise
        if self._worker.cancelled() and self._runner.result is not None:
            return SessionState(result=self._runner.result)
        return SessionState(result=self._worker.result())

    async def advance(self, request_id: str, response: Response) -> SessionState:
        if not isinstance(response, Response):
            raise TypeError("Expected a Response")
        return await self._send(request_id, response)

    async def advance_dict(self, payload: dict) -> SessionState:
        """Accept a decoded v1 reply. Invalid packets never consume the pending request."""
        if (
            not isinstance(payload, dict)
            or set(payload) != {"schema_version", "request_id", "response"}
            or payload["schema_version"] != SESSION_VERSION
            or not isinstance(payload["request_id"], str)
            or not isinstance(payload["response"], dict)
        ):
            raise ValueError("Invalid session response")
        try:
            response = Response(**payload["response"])
        except (TypeError, ValueError):
            raise ValueError("Invalid session response") from None
        return await self.advance(payload["request_id"], response)

    async def fail(self, request_id: str, *, retryable=False) -> SessionState:
        """Report a failed inference. Never forward raw service error messages."""
        error = TemporaryModelError if retryable else ModelError
        return await self._send(request_id, error("model_unavailable"))

    async def _send(self, request_id, response):
        if (
            self._worker is None
            or not self._ready.done()
            or self._ready.result().request_id != request_id
        ):
            raise ValueError("Unexpected or already consumed request ID")
        if not self._closed and not self._reply.done():
            # Consume before yielding so a duplicate cannot replay a write.
            self._ready = asyncio.get_running_loop().create_future()
            self._reply.set_result(response)
        return await self.current()

    async def close(self):
        """Stop outstanding work and wait for the runner to release resources."""
        self._closed = True
        worker = self._worker
        if worker is not None and not worker.done():
            if not worker.cancelling():
                worker.cancel()
            await asyncio.gather(worker, return_exceptions=True)


async def run_batch(sessions, sample, *, max_batch_size=8) -> list[Result]:
    """Drive a bounded group of fresh sessions with an async, ID-keyed sampler.

    Sample ready sessions without a barrier: others may be waiting for a
    container or a model permit held by a ready session.
    """
    if (
        not isinstance(max_batch_size, int)
        or isinstance(max_batch_size, bool)
        or max_batch_size < 1
    ):
        raise ValueError("Invalid batch size")
    queued = iter(sessions)
    results = []
    active = {}
    jobs = {}
    try:
        while True:
            for session in islice(queued, max_batch_size - len(active)):
                i = len(results)
                results.append(None)
                active[i] = session
                jobs[asyncio.create_task(session.start())] = i
            if not jobs:
                return results
            completed, _ = await asyncio.wait(jobs, return_when=asyncio.FIRST_COMPLETED)
            batch = {}
            for job in sorted(completed, key=jobs.get):
                i = jobs.pop(job)
                state = job.result()
                if state.done:
                    results[i] = state.result
                    await active.pop(i).close()
                else:
                    batch[i] = state.request
            if not batch:
                continue
            try:
                # An unresponsive sampler must not outlive the last waiting episode.
                async with asyncio.timeout_at(max(active[i]._deadline for i in batch)):
                    replies = await sample(tuple(batch.values()))
            except (TemporaryModelError, TimeoutError, ConnectionError):
                for i, pending in batch.items():
                    retry = active[i].fail(pending.request_id, retryable=True)
                    jobs[asyncio.create_task(retry)] = i
                continue
            if set(replies) != {pending.request_id for pending in batch.values()}:
                raise ValueError("Sampler returned mismatched request IDs")
            for i, pending in batch.items():
                reply = replies[pending.request_id]
                if reply is None:
                    step = active[i].fail(pending.request_id)
                else:
                    step = active[i].advance(pending.request_id, reply)
                jobs[asyncio.create_task(step)] = i
    finally:
        for job in jobs:
            job.cancel()
        await asyncio.gather(*jobs, return_exceptions=True)
        await asyncio.gather(*(session.close() for session in active.values()))
