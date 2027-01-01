"""SDK commands and lazy compatibility entry points for the OJ platform."""

import argparse
import asyncio
import os
import sys
from dataclasses import asdict
from pathlib import Path

from lightningarena import __version__
from lightningarena.core import Budget, InfrastructureError, canonical


def _management(parser, command, arguments):
    try:
        if command == "benchmark":
            from backend.scripts.run_agent_quality_benchmark import main as run
        elif command == "report":
            from backend.scripts.agent_evaluation_report import main as run
        else:
            from backend.scripts.create_admin import main as run
    except ModuleNotFoundError as exc:
        parser.error(
            f"Missing {exc.name}. Install 'lightningarena[platform]' for management commands."
        )

    return run(arguments, prog=f"arena {command}")


def _parser(*, data_commands=False):
    parser = argparse.ArgumentParser(
        prog="arena", description="LightningArena coding tasks and OJ management"
    )
    parser.add_argument("--version", action="version", version=f"LightningArena {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)
    if data_commands:
        from lightningarena.data.cli import add_parser

        add_parser(sub)
    else:
        sub.add_parser("data", help="Import, verify, release and measure programming data")
    for command in ("benchmark", "report", "create-admin"):
        sub.add_parser(command, help="Platform management command")
    tasks = sub.add_parser("tasks", help="Discover packaged tasks")
    tasks.add_argument("operation", choices=["list"])
    episode = sub.add_parser("run", help="Solve and grade a packaged task in Docker")
    episode.add_argument("task", help="two-sum, stats or a dataset example ID with --release")
    episode.add_argument("--release", type=Path, help="Versioned local dataset")
    episode.add_argument("--interface", choices=("function", "stdio"))
    episode.add_argument(
        "--agent",
        choices=("scripted", "mock", "single", "coding", "code"),
        default="scripted",
        help="single uses a mock model, coding and code require an explicit API endpoint",
    )
    episode.add_argument("--model")
    episode.add_argument(
        "--base-url", help="OpenAI-compatible API base. Set ARENA_MODEL_API_KEY separately."
    )
    episode.add_argument("--output", type=Path, default=Path(".arena/runs"))
    experiment = sub.add_parser("experiment", help="Compare deterministic agents")
    experiment.add_argument("operation", choices=["run"])
    experiment.add_argument(
        "--agents", nargs="+", choices=["scripted", "mock", "single"], default=["mock", "single"]
    )
    experiment.add_argument("--max-concurrency", type=int, default=1)
    experiment.add_argument("--repetitions", type=int, default=1)
    experiment.add_argument("--seed", type=int, default=0)
    experiment.add_argument("--output", type=Path, default=Path(".arena/experiments"))
    for p in [episode, experiment]:
        for name in ("steps", "calls", "tests", "tokens", "seconds"):
            p.add_argument("--" + name, type=int, default=getattr(Budget(), name))
    replay = sub.add_parser("replay", help="View recorded events offline")
    replay.add_argument("--reexecute", action="store_true", help="Re-run actions in Docker")
    evaluate = sub.add_parser("evaluate", help="Re-grade a frozen candidate in Docker")
    for p in (replay, evaluate, episode, experiment):
        p.add_argument("--private-dir", type=Path, default=Path(".arena/private"))
    for p in (replay, evaluate):
        p.add_argument("directory", type=Path)
    return parser


def _tasks():
    from lightningarena.tasks import load_task

    return [load_task("two-sum", mode) for mode in ("function", "stdio")] + [load_task("stats")]


def _execute(args):
    from lightningarena.agents import CodingAgent, RawCodeAgent
    from lightningarena.examples import example_agent
    from lightningarena.experiments import Experiment
    from lightningarena.model_clients import OpenAICompatibleClient
    from lightningarena.sdk import run
    from lightningarena.tasks import load_task
    from lightningarena.trajectories import reevaluate, reexecute, replay

    if args.command == "tasks":
        print(
            canonical(
                [
                    {
                        "id": t.id,
                        "version": t.version,
                        "interface": t.interface,
                        "digest": t.fingerprint,
                    }
                    for t in _tasks()
                ]
            )
        )
        return 0
    if args.command == "replay":
        if not args.reexecute:
            for event in replay(args.directory):
                print(canonical(event))
            return 0
        result = asyncio.run(reexecute(args.directory, private_dir=args.private_dir))
        print(canonical(result))
        return int(not all(v for k, v in result.items() if k != "result"))
    if args.command == "evaluate":
        evaluation = asyncio.run(reevaluate(args.directory, private_dir=args.private_dir))
        print(canonical({**asdict(evaluation), "reward": evaluation.reward}))
        return int(not evaluation.reward)
    budget = Budget(
        steps=args.steps,
        calls=args.calls,
        tests=args.tests,
        seconds=args.seconds,
        tokens=args.tokens,
    )
    if args.command == "experiment":
        factories = {
            name: (lambda task, seed, n=name: example_agent(task, n)) for name in args.agents
        }
        experiment = Experiment(
            repetitions=args.repetitions, seed=args.seed, max_concurrency=args.max_concurrency
        )
        result = asyncio.run(
            experiment.run(
                _tasks(), factories, budget=budget, output=args.output, private_dir=args.private_dir
            )
        )
        print(canonical(result))
        return int(result["overall"]["valid"] != result["overall"]["attempts"])
    evaluator = None
    if args.release:
        from lightningarena.data.dataset import Dataset

        dataset = Dataset(args.release)
        if dataset.ref.kind != "dataset" or args.interface or args.agent not in ("coding", "code"):
            raise ValueError(
                "Supply a dataset release and --agent coding or code, without --interface"
            )
        item = dataset.get(args.task)
        if "external_model" not in item.allowed_uses:
            raise ValueError("External model not authorized")
        task, evaluator = item.task(), item.evaluator()
    else:
        if args.task not in ("two-sum", "stats"):
            raise ValueError("Unknown packaged task")
        task = load_task(args.task, args.interface)
    if args.agent in ("coding", "code"):
        if not args.model or not args.base_url:
            raise ValueError("External models require --model and --base-url")
        if args.agent == "code" and task.kind != "algorithm":
            raise ValueError("Raw code generation requires an algorithm task")
        agent = (CodingAgent if args.agent == "coding" else RawCodeAgent)(
            OpenAICompatibleClient(
                args.base_url, args.model, api_key=os.getenv("ARENA_MODEL_API_KEY")
            )
        )
    else:
        if args.model or args.base_url:
            raise ValueError("External model options require --agent coding")
        agent = example_agent(task, args.agent)
    result = run(
        task,
        agent,
        budget=budget,
        output=args.output,
        private_dir=args.private_dir,
        evaluator=evaluator,
    )
    print(canonical({**result.summary(), "directory": str(args.output / result.episode_id)}))
    return int(result.reward != 1)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    parser = _parser(data_commands=bool(argv and argv[0] == "data"))
    if argv and argv[0] in {"benchmark", "report", "create-admin"}:
        return _management(parser, argv[0], argv[1:])
    args = parser.parse_args(argv)
    try:
        if args.command == "data":
            return args.handler(args)
        return _execute(args)
    except (ValueError, OSError, InfrastructureError) as exc:
        parser.error(str(exc))
