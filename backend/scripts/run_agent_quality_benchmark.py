import argparse
import json
from importlib.resources import files
from pathlib import Path

from backend.services.agent_quality import AgentQualityEvaluation, quality_gate_passes

DEFAULT_DATASET = files("lightningarena").joinpath("multi-agent-quality-v1.json")


def evaluate_dataset(path: Path) -> dict:
    payload = json.loads(path.read_text(encoding="utf-8"))
    threshold = int(payload.get("threshold", 82))
    results = []
    for case in payload.get("cases", []):
        evaluation = AgentQualityEvaluation.model_validate(case["evaluation"])
        actual = quality_gate_passes(evaluation, threshold=threshold)
        expected = bool(case["expected_pass"])
        results.append(
            {
                "id": case["id"],
                "expected_pass": expected,
                "actual_pass": actual,
                "passed": actual == expected,
            }
        )
    passed = sum(1 for result in results if result["passed"])
    return {
        "dataset": str(path),
        "threshold": threshold,
        "total": len(results),
        "passed": passed,
        "failed": len(results) - passed,
        "cases": results,
    }


def main(argv: list[str] | None = None, *, prog: str | None = None) -> int:
    parser = argparse.ArgumentParser(prog=prog, description="Run the LightningArena Agent quality-gate benchmark.")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    args = parser.parse_args(argv)
    report = evaluate_dataset(args.dataset)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["failed"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
