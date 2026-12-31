"""Public entry points. Synchronous callers only own the outer event loop."""

import asyncio
import uuid
from pathlib import Path

from lightningarena.core import Budget
from lightningarena.execution import EpisodeRunner
from lightningarena.runtime.docker import DEFAULT_IMAGE
from lightningarena.trajectories import Recorder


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
    episode_id = uuid.uuid4().hex
    record = (
        None
        if output is None
        else Recorder(output, episode_id, task, agent, budget, store, seed=seed)
    )
    runner = EpisodeRunner(
        task,
        agent,
        budget=budget,
        image=image,
        evaluator=evaluator,
        store=store,
        private_dir=private_dir,
        episode_id=episode_id,
        record=record,
        container_limiter=container_limiter,
        model_limiter=model_limiter,
    )
    return await runner.run()


def run(task, agent, **options):
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(run_async(task, agent, **options))
    raise RuntimeError("An event loop is active. Use await run_async(...)")
