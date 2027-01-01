"""Offline rehearsal of the Arena/Mind boundary. Uses Docker and synthetic model replies."""

import argparse
import asyncio
import json
import secrets
import subprocess
import sys
import uuid
from pathlib import Path

from lightningarena import RawCodeAgent, Session
from lightningarena.core import canonical
from lightningarena.data import export_sft, ingest, publish
from lightningarena.data.measure import compare, measure


async def rehearse(root: Path):
    root.mkdir(mode=0o700, exist_ok=False, parents=True)
    # Keep the two source groups disjoint. Generate the independent checks locally.
    n = 1 + secrets.randbelow(100000)
    word = secrets.token_hex(10)
    samples = [
        {
            "id": "increment",
            "split": "train",
            "instruction": "Return the integer increased by one.",
            "interface": "function",
            "signature": "def increment(n)",
            "samples": [{"input": "0", "output": "1"}],
            "checks": [{"input": str(n), "output": str(n + 1)}],
            "solution": "def increment(n):\n    return n + 1\n",
        },
        {
            "id": "echo",
            "split": "test",
            "instruction": "Print the input line unchanged.",
            "interface": "stdio",
            "checks": [{"input": word, "output": word}],
            "allowed_uses": ["evaluate"],
        },
    ]
    source = ingest(
        "synthetic",
        samples,
        root=root,
        license="self-authored fixtures",
        allowed_uses=["train", "export", "evaluate"],
    )
    dataset = await publish("preflight", "v1", [source], root=root, verify=True)
    training = root / "sft"
    export_sft(dataset, training)
    # Independent consumer: cannot import installed packages, the SDK or the checkout.
    command = [sys.executable, "-I", "-S", str(Path(__file__).with_name("read_sft.py").resolve())]
    consumer = json.loads(subprocess.check_output([*command, str(training.resolve())], cwd=root))
    if consumer["rows"] != 1 or not consumer["verified_only"]:
        raise ValueError("Unexpected training selection")

    for label, code in [("before", "print(0)"), ("after", "print(input())")]:
        answers = root / f"{label}.jsonl"
        answers.write_text(canonical({"id": "echo", "code": code}) + "\n", encoding="utf-8")
        await measure(dataset, split="test", output=root / label, answers=answers)
    comparison = compare(root / "before/report.json", root / "after/report.json")
    if comparison["gained"] != ["echo"]:
        raise ValueError("Expected the simulated candidate to change from WA to AC")
    # External driving of the same agent, without importing Mind or sharing its state.
    item = dataset.get("echo")
    async with Session(
        item.task(),
        RawCodeAgent(None),
        model="scripted-sampler",
        evaluator=item.evaluator(),
        output=root / "sessions",
    ) as session:
        state = await session.start()
        if state.done:
            raise RuntimeError("No model request. Check the judge image and Docker service.")
        request = state.request.to_dict()
        state = await session.advance_dict(
            {
                "schema_version": "1.0",
                "request_id": request["request_id"],
                "response": {"text": "print(input())", "policy_version": "fixture-v1"},
            }
        )
        if not state.done or state.result.evaluation_verdict != "ac":
            raise ValueError("External session failed")
    report = {
        "origin": "mock",
        "trained": False,
        "sft": consumer,
        "comparison": comparison,
        "external_verdict": state.result.evaluation_verdict,
    }
    (root / "preflight.json").write_text(canonical(report) + "\n", encoding="utf-8")
    print(canonical({"path": str(root), **report}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(".arena/preflight") / uuid.uuid4().hex)
    asyncio.run(rehearse(parser.parse_args().output))
