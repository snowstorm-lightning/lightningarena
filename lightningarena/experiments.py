"""Bounded, single-machine paired comparisons. Each factory returns fresh state."""

import asyncio
import time
import uuid
from collections import Counter
from dataclasses import asdict, dataclass
from pathlib import Path

from lightningarena.core import Budget, canonical
from lightningarena.runtime.docker import DEFAULT_IMAGE
from lightningarena.sdk import run_async


def summarize(rows):
    unique = {}
    for row in rows:
        unique.setdefault(row["episode_id"], row)
    rows = list(unique.values())
    valid = sum(r["evaluation_verdict"] is not None for r in rows)
    success = sum(r["reward"] == 1 for r in rows)
    calls = sum(r["calls"] for r in rows)
    missing = sum(r["missing_usage"] for r in rows)
    return {
        "attempts": len(rows),
        "valid": valid,
        "successes": success,
        "success_per_attempt": success / len(rows) if rows else None,
        "success_per_valid": success / valid if valid else None,
        "failures": dict(Counter(r["failure_origin"] for r in rows if r["failure_origin"])),
        "calls": calls,
        "usage_missing_ratio": missing / calls if calls else None,
        "tokens": sum(r["tokens"] or 0 for r in rows) if calls and not missing else None,
        "estimated_tokens": sum(r["estimated_tokens"] for r in rows),
        "episode_seconds": sum(r["elapsed"] for r in rows),
    }


@dataclass(frozen=True)
class Experiment:
    repetitions: int = 1
    seed: int = 0
    max_concurrency: int = 1
    max_models: int = 1
    max_containers: int = 2

    def __post_init__(self):
        for limit in (self.repetitions, self.max_concurrency, self.max_models, self.max_containers):
            if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1:
                raise ValueError("Positive integer limits required")

    async def run(
        self,
        tasks,
        factories,
        *,
        output=Path(".arena/experiments"),
        budget=Budget(),
        image=DEFAULT_IMAGE,
        private_dir=Path(".arena/private"),
        store=None,
    ):
        """Function signature for each agent factory is (task, seed) -> Agent."""
        if not tasks or not factories:
            raise ValueError("Empty comparison")
        folder = Path(output) / uuid.uuid4().hex
        folder.mkdir(mode=0o700, parents=True)
        config = {
            "protocol": 1,
            "experiment": asdict(self),
            "budget": asdict(budget),
            "strategies": list(factories),
            "tasks": [t.fingerprint for t in tasks],
            "image": image,
        }
        (folder / "config.json").write_text(canonical(config) + "\n")
        models = asyncio.Semaphore(self.max_models)
        containers = asyncio.Semaphore(self.max_containers)
        queue = asyncio.Queue()
        for task in tasks:
            for i in range(self.repetitions):
                for name in factories:
                    queue.put_nowait((task, self.seed + i, name, time.monotonic()))
        rows = []
        active = set()

        async def worker():
            while not queue.empty():
                task, seed, name, queued = queue.get_nowait()
                agent = factories[name](task, seed)
                identities = {id(agent)}
                if hasattr(agent, "model"):
                    identities.add(id(agent.model))
                if identities & active:
                    raise ValueError(
                        "Concurrent attempts require independent agent and model instances"
                    )
                active.update(identities)
                wait = time.monotonic() - queued
                try:
                    result = await run_async(
                        task,
                        agent,
                        output=folder,
                        budget=budget,
                        seed=seed,
                        private_dir=private_dir,
                        store=store,
                        image=image,
                        model_limiter=models,
                        container_limiter=containers,
                    )
                finally:
                    active.difference_update(identities)
                row = {
                    **result.summary(),
                    "task": task.id,
                    "task_digest": task.fingerprint,
                    "strategy": name,
                    "seed": seed,
                    "interface": task.interface,
                    "queue_seconds": wait,
                }
                with (folder / "attempts.jsonl").open("a") as f:
                    f.write(canonical(row) + "\n")
                rows.append(row)

        async with asyncio.TaskGroup() as group:
            for _ in range(min(queue.qsize(), self.max_concurrency)):
                group.create_task(worker())
        rows.sort(key=lambda r: (r["task_digest"], r["seed"], r["strategy"]))
        report = {
            "experiment": folder.name,
            "attempts": rows,
            "overall": summarize(rows),
            "strategies": {
                name: summarize(r for r in rows if r["strategy"] == name) for name in factories
            },
        }
        (folder / "report.json").write_text(canonical(report) + "\n")
        return report
