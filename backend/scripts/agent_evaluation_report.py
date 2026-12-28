import argparse
import json

from backend.core.database import SessionLocal
from backend.models import AgentRun, AgentStep
from backend.services.agent_metrics import build_agent_evaluation_metrics


def main(argv: list[str] | None = None, *, prog: str | None = None) -> int:
    parser = argparse.ArgumentParser(prog=prog, description="Summarize persisted LightningArena Agent quality evaluations.")
    parser.add_argument("--limit", type=int, default=500, help="Maximum recent runs to include.")
    args = parser.parse_args(argv)
    limit = max(1, min(args.limit, 5000))

    db = SessionLocal()
    try:
        runs = db.query(AgentRun).order_by(AgentRun.created_at.desc()).limit(limit).all()
        run_ids = [run.id for run in runs]
        steps = db.query(AgentStep).filter(AgentStep.run_id.in_(run_ids)).all() if run_ids else []
        report = build_agent_evaluation_metrics(runs, steps)
        print(json.dumps(report.model_dump(), ensure_ascii=False, indent=2))
    finally:
        db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
