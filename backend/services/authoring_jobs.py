"""Problem authoring jobs dispatched by both the API and queue worker."""

from pydantic import ValidationError

from backend.ai.providers import AIProviderUnavailableError
from backend.core.database import SessionLocal
from backend.core.time import utc_now
from backend.models import AgentRun, User
from backend.schemas.problem_authoring import ProblemAuthoringRequest, ProblemImportRequest
from backend.services.problem_authoring_agent import (
    AgentRunFailedError,
    AgentRunProviderUnavailableError,
    ProblemAuthoringAgentService,
    load_json,
)


def execute_authoring_job(run_id: str, user_id: str, *, session_factory=SessionLocal) -> None:
    db = session_factory()
    try:
        run = db.query(AgentRun).filter(AgentRun.id == run_id).first()
        user = db.query(User).filter(User.id == user_id).first()
        if not run or not user:
            return
        run_input = load_json(run.input_json, {})
        session_id = str(run_input.get("agent_session_id") or run.id)
        service = ProblemAuthoringAgentService(db)
        if run.run_type == "problem_import":
            payload = ProblemImportRequest.model_validate(run_input)
            service.create_import_draft(
                payload, user, agent_session_id=session_id, existing_run=run
            )
        elif run.run_type == "problem_authoring":
            payload = ProblemAuthoringRequest.model_validate(run_input)
            service.create_draft(payload, user, agent_session_id=session_id, existing_run=run)
        else:
            run.status = "failed"
            run.error_message = f"Unsupported agent run type: {run.run_type}"
            run.finished_at = utc_now()
            db.commit()
    except (
        AgentRunProviderUnavailableError,
        AgentRunFailedError,
        AIProviderUnavailableError,
        ValidationError,
        ValueError,
    ) as exc:
        db.rollback()
        run = db.query(AgentRun).filter(AgentRun.id == run_id).first()
        if run and run.status == "running":
            run.status = "failed"
            run.error_message = _agent_background_error_message(exc)
            run.finished_at = utc_now()
            db.commit()
    finally:
        db.close()


def _agent_background_error_message(
    exc: AgentRunProviderUnavailableError
    | AgentRunFailedError
    | AIProviderUnavailableError
    | ValidationError
    | ValueError,
) -> str:
    if isinstance(exc, ValidationError):
        entries = []
        for error in exc.errors()[:8]:
            location = ".".join(str(part) for part in error.get("loc", ())) or "payload"
            error_type = str(error.get("type") or "invalid")
            entries.append(f"{location}: {error_type}")
        suffix = (
            f"; {len(exc.errors()) - len(entries)} more" if len(exc.errors()) > len(entries) else ""
        )
        return f"Invalid agent run input: {', '.join(entries) or 'invalid'}{suffix}"
    return str(exc)
