"""Single-attempt, paired measurements on a fixed Arena release."""

import asyncio
import json
import os
from collections import Counter
from dataclasses import asdict
from itertools import islice
from pathlib import Path

from lightningarena.agents import CodingAgent, RawCodeAgent
from lightningarena.core import Budget, canonical, digest
from lightningarena.experiments import summarize
from lightningarena.model_clients import MockModelClient, OpenAICompatibleClient
from lightningarena.sdk import run_async
from lightningarena.trajectories import implementation_digest

_METRICS = (
    "episode_id",
    "episode_status",
    "termination_reason",
    "failure_origin",
    "candidate_digest",
    "evaluation_verdict",
    "reward",
    "calls",
    "steps",
    "tests",
    "tokens",
    "estimated_tokens",
    "missing_usage",
    "elapsed",
)


def _answers(path, selected, agent):
    answers = {}
    with Path(path).open(encoding="utf-8") as lines:
        for number, line in enumerate(lines, 1):
            try:
                row = json.loads(line)
                key = row["id"]
                values = [row["code"]] if "code" in row else row["responses"]
                if (
                    row.get("origin", "mock") != "mock"
                    or ("code" in row and "responses" in row)
                    or not isinstance(key, str)
                    or key in answers
                    or not isinstance(values, list)
                    or not values
                    or not all(isinstance(value, str | dict) for value in values)
                    or ("code" in row and not isinstance(row["code"], str))
                    or (agent == "code" and (len(values) != 1 or not isinstance(values[0], str)))
                ):
                    raise ValueError
                answers[key] = values
            except (TypeError, ValueError, KeyError):
                raise ValueError(f"Invalid mock answer on line {number}") from None
    if set(answers) != selected:
        raise ValueError("Provide exactly one mock answer per eligible example ID")
    return answers


def _overall(rows):
    totals = summarize(rows)
    totals.update(
        coverage=totals["valid"] / totals["attempts"],
        verdicts=dict(Counter(row["evaluation_verdict"] or "ungraded" for row in rows)),
        reasons=dict(Counter(row["termination_reason"] for row in rows)),
    )
    return totals


async def measure(
    dataset,
    *,
    split,
    output,
    answers=None,
    model=None,
    base_url=None,
    agent="code",
    limit=None,
    temperature=0,
    max_tokens=1024,
    budget=Budget(),
):
    """Measure one fixed cohort. The output directory must be new."""
    mock = answers is not None
    if (mock and (model or base_url)) or (not mock and not (model and base_url)):
        raise ValueError("Choose --answers or both --model and --base-url")
    if agent not in ("code", "coding") or not 0 <= temperature <= 2 or max_tokens < 1:
        raise ValueError("Invalid generation settings")
    if limit is not None and limit < 1:
        raise ValueError("Limit must be positive")

    if dataset.ref.kind != "dataset":
        raise ValueError("Measure a published dataset release")

    def selection():
        return islice((item for item in dataset.examples() if item.split == split), limit)

    # Preflight the whole cohort without retaining reference solutions or private cases.
    ids = set()
    skipped = []
    for item in selection():
        if "evaluate" not in item.allowed_uses:
            raise ValueError("Missing evaluation permission")
        if not mock and "external_model" not in item.allowed_uses:
            raise ValueError("Missing external_model permission")
        if not item.ready:
            skipped.append(item.id)
        elif item.id in ids:
            raise ValueError("Duplicate example IDs")
        else:
            ids.add(item.id)
    if not ids:
        raise ValueError("No independently evaluable examples in this selection")
    fixtures = _answers(answers, ids, agent) if mock else None
    controls = {
        "dataset": dataset.ref.to_dict(),
        "split": split,
        "origin": "mock" if mock else "openai_compatible",
        "implementation": implementation_digest(),
        "agent": agent,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "budget": asdict(budget),
        "skipped_uncheckable": skipped,
        "tasks": [],
    }
    root = Path(output).expanduser()
    root.mkdir(parents=True, mode=0o700, exist_ok=False)
    rows = []
    images = set()
    for item in selection():
        if item.id not in ids:
            continue
        task, evaluator = item.task(), item.evaluator()
        controls["tasks"].append(
            {
                "id": item.id,
                "task_digest": task.fingerprint,
                "evaluator": evaluator.version,
                "checks_digest": evaluator.checks_digest,
                "time_ms": evaluator.time_ms,
                "seconds": evaluator.seconds,
            }
        )
        client = (
            MockModelClient(fixtures[item.id])
            if mock
            else OpenAICompatibleClient(base_url, model, api_key=os.getenv("ARENA_MODEL_API_KEY"))
        )
        policy = RawCodeAgent if agent == "code" else CodingAgent
        result = await run_async(
            task,
            policy(client, temperature=temperature, max_tokens=max_tokens),
            budget=budget,
            evaluator=evaluator,
            output=root / "runs",
        )
        if result.image:
            images.add(result.image)
        if result.evaluation and evaluator.runtime.image != result.image:
            raise ValueError("Work and evaluation used different images")
        if len(images) > 1:
            raise ValueError("Docker image changed during measurement")
        summary = result.summary()
        # Keep raw prompts, candidate source and runtime identifiers in local runs only.
        rows.append({"id": item.id, **{key: summary[key] for key in _METRICS}})
    controls["image"] = next(iter(images), None)
    report = {
        "protocol": "arena-measure-v1",
        "controls": controls,
        "model": f"mock-{digest(fixtures)}" if mock else model,
        "attempts": rows,
        "overall": _overall(rows),
    }
    report["digest"] = digest(report)
    with (root / "report.json").open("x", encoding="utf-8") as out:
        out.write(canonical(report) + "\n")
    return report


def _read(path):
    try:
        data = json.loads(Path(path).read_bytes())
        checksum = data.pop("digest")
        rows = data["attempts"]
        if (
            data["protocol"] != "arena-measure-v1"
            or checksum != digest(data)
            or not rows
            or not data["model"]
            or data["controls"]["origin"] not in ("mock", "openai_compatible")
            or "image" not in data["controls"]
            or len({row["episode_id"] for row in rows}) != len(rows)
            or len({row["id"] for row in rows}) != len(rows)
            or data["overall"] != _overall(rows)
            or [t["id"] for t in data["controls"]["tasks"]] != [r["id"] for r in rows]
        ):
            raise ValueError
        return data
    except (AttributeError, KeyError, TypeError, ValueError):
        raise ValueError("Invalid or modified measurement report") from None


def compare(before, after):
    """Only count changes of correctness when both attempts have a valid verdict."""
    left, right = _read(before), _read(after)
    if left["controls"] != right["controls"] or not left["controls"]["image"]:
        raise ValueError("Comparison requires matching tasks, settings, model origin and image")
    if {r["episode_id"] for r in left["attempts"]} & {r["episode_id"] for r in right["attempts"]}:
        raise ValueError("Cannot compare a run with itself")
    changes = {"gained": [], "lost": [], "ungraded_pair": []}
    for a, b in zip(left["attempts"], right["attempts"], strict=True):
        if None in (a["evaluation_verdict"], b["evaluation_verdict"]):
            changes["ungraded_pair"].append(a["id"])
        elif a["reward"] != b["reward"]:
            changes["gained" if b["reward"] else "lost"].append(a["id"])
    return {
        "origin": left["controls"]["origin"],
        "dataset": left["controls"]["dataset"],
        "split": left["controls"]["split"],
        "before": {"model": left["model"], **left["overall"]},
        "after": {"model": right["model"], **right["overall"]},
        "success_per_attempt_delta": (
            right["overall"]["success_per_attempt"] - left["overall"]["success_per_attempt"]
        ),
        **changes,
    }


def _measure_cli(args):
    from lightningarena.data.dataset import Dataset

    report = asyncio.run(
        measure(
            Dataset(args.release),
            split=args.split,
            output=args.output,
            answers=args.answers,
            model=args.model,
            base_url=args.base_url,
            agent=args.agent,
            limit=args.limit,
            temperature=args.temperature,
            max_tokens=args.max_tokens,
            budget=Budget(
                **{k: getattr(args, k) for k in ("steps", "tests", "calls", "seconds", "tokens")}
            ),
        )
    )
    print(
        canonical(
            {
                "report": str(args.output / "report.json"),
                "origin": report["controls"]["origin"],
                "skipped": len(report["controls"]["skipped_uncheckable"]),
                **report["overall"],
            }
        )
    )
    return int(report["overall"]["valid"] != report["overall"]["attempts"])


def _compare_cli(args):
    print(canonical(compare(args.before, args.after)))
    return 0


def add_parser(subparsers):
    measure_parser = subparsers.add_parser("measure", help="Measure one release split in Docker")
    measure_parser.add_argument("release", type=Path)
    measure_parser.add_argument("--split", required=True)
    measure_parser.add_argument("--output", type=Path, required=True)
    measure_parser.add_argument("--agent", choices=("code", "coding"), default="code")
    measure_parser.add_argument("--answers", type=Path, help="Offline mock answers in JSONL")
    measure_parser.add_argument("--model")
    measure_parser.add_argument("--base-url")
    measure_parser.add_argument("--limit", type=int)
    measure_parser.add_argument("--temperature", type=float, default=0.0)
    measure_parser.add_argument("--max-tokens", type=int, default=1024)
    for name in ("steps", "tests", "calls", "tokens", "seconds"):
        measure_parser.add_argument("--" + name, type=int, default=getattr(Budget(), name))
    measure_parser.set_defaults(handler=_measure_cli)

    comparison = subparsers.add_parser("compare", help="Compare two compatible measurement reports")
    comparison.add_argument("before", type=Path)
    comparison.add_argument("after", type=Path)
    comparison.set_defaults(handler=_compare_cli)
