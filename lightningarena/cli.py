"""Expose the existing management scripts through the arena command."""

import argparse

from lightningarena import __version__


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="arena", description="LightningArena management tools")
    parser.add_argument("--version", action="version", version=f"LightningArena {__version__}")
    parser.add_argument("command", choices=("benchmark", "report", "create-admin"))
    parser.add_argument("args", nargs=argparse.REMAINDER, help="Run arena COMMAND --help for options")
    args = parser.parse_args(argv)

    try:
        if args.command == "benchmark":
            from backend.scripts.run_agent_quality_benchmark import main as run
        elif args.command == "report":
            from backend.scripts.agent_evaluation_report import main as run
        else:
            from backend.scripts.create_admin import main as run
    except ModuleNotFoundError as exc:
        parser.error(f"Missing {exc.name}. Install 'lightningarena[platform]' for management commands.")

    return run(args.args, prog=f"arena {args.command}")
