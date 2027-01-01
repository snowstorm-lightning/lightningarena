"""Public entry points. Synchronous callers only own the outer event loop."""

import asyncio
import uuid
from pathlib import Path

from lightningarena.core import Budget
from lightningarena.execution import EpisodeRunner
from lightningarena.runtime.docker import DEFAULT_IMAGE
from lightningarena.trajectories import Recorder


def _create_runner(
    task, agent, *, budget=Budget(), output=Path(".arena/runs"), seed=0, store=None, **options
):
    episode_id = uuid.uuid4().hex
    record = (
        None
        if output is None
        else Recorder(output, episode_id, task, agent, budget, store, seed=seed)
    )
    return EpisodeRunner(
        task, agent, budget=budget, store=store, episode_id=episode_id, record=record, **options
    )


async def run_async(
    task,
    agent,
    *,
    budget=Budget(),
    image=DEFAULT_IMAGE,
    output=Path(".arena/runs"),
    private_dir=Path(".arena/private"),
    evaluator=None,
    store=None,
    seed=0,
    model_limiter=None,
    container_limiter=None,
):
    return await _create_runner(
        task,
        agent,
        budget=budget,
        image=image,
        evaluator=evaluator,
        store=store,
        private_dir=private_dir,
        output=output,
        seed=seed,
        container_limiter=container_limiter,
        model_limiter=model_limiter,
    ).run()


def run(task, agent, **options):
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(run_async(task, agent, **options))
    raise RuntimeError("An event loop is active. Use await run_async(...)")
