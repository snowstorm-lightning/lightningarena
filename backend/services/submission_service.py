import json
import logging
import uuid
from datetime import datetime

from sqlalchemy import case, func, update
from sqlalchemy.orm import Session

from backend.core.config import settings
from backend.core.languages import Language
from backend.core.time import utc_now
from backend.models import Problem, Submission, SubmissionResult, SubmissionStatus, TestCase
from backend.schemas.submission import (
    SubmissionCreate,
    SubmissionDetail,
    SubmissionListItem,
    TestCaseResultResponse,
)
from backend.services.function_mode import wrap_function_submission
from backend.services.problem_modes import FUNCTION_SIGNATURES
from backend.services.queue_service import queue_service

logger = logging.getLogger(__name__)

JUDGE_SERVICE_UNAVAILABLE_MESSAGE = "Judge service unavailable"
HIDDEN_FAILURE_ERROR_MESSAGES = {
    "ce": "Compilation error on a hidden testcase.",
    "re": "Runtime error on a hidden testcase.",
    "tle": "Time limit exceeded on a hidden testcase.",
    "mle": "Memory limit exceeded on a hidden testcase.",
    "se": "System error on a hidden testcase.",
}


class JudgeServiceUnavailableError(RuntimeError):
    """Raised when production policy requires a live async judge worker."""


class SubmissionService:
    def __init__(self, db: Session):
        self.db = db

    def create_submission(
        self,
        submission_data: SubmissionCreate,
        user_id: str,
        ip_address: str | None = None,
        is_admin: bool = False,
    ) -> Submission:
        """Create a new submission and queue it for judging."""
        if submission_data.run_testcases:
            raise ValueError("Custom run testcases are only supported for public runs")
        # Verify problem exists
        if not Language.is_supported(submission_data.language):
            raise ValueError(f"Unsupported language: {submission_data.language}")
        problem = self.db.query(Problem).filter(Problem.id == submission_data.problem_id).first()
        if not problem:
            raise ValueError("Problem not found")
        if not problem.is_public and not is_admin:
            raise ValueError("Problem not found")
        judge_mode = self._resolve_judge_mode(submission_data, problem)
        judge_code = self._prepare_judge_code(submission_data, problem, judge_mode)
        self._ensure_judge_dispatch_available()

        # Create submission
        submission = Submission(
            id=uuid.uuid4(),
            user_id=user_id,
            problem_id=submission_data.problem_id,
            code=submission_data.code,
            language=submission_data.language,
            status=SubmissionStatus.PENDING,
            is_full_submission=True,
            ip_address=ip_address,
        )
        self.db.add(submission)
        self.db.commit()
        self.db.refresh(submission)

        try:
            self._queue_or_judge_now(
                submission,
                use_hidden=True,
                judge_code=judge_code,
                judge_mode=judge_mode,
            )
        except JudgeServiceUnavailableError:
            self._mark_submission_judge_unavailable(submission)
            raise

        # Count only full submissions that were accepted into the judge dispatch path.
        self._increment_problem_total_submissions(problem)
        self.db.commit()

        return submission

    def create_run(
        self,
        submission_data: SubmissionCreate,
        user_id: str,
        ip_address: str | None = None,
        is_admin: bool = False,
    ) -> Submission:
        """Create a run (test with public testcases only)."""
        # Verify problem exists
        if not Language.is_supported(submission_data.language):
            raise ValueError(f"Unsupported language: {submission_data.language}")
        problem = self.db.query(Problem).filter(Problem.id == submission_data.problem_id).first()
        if not problem:
            raise ValueError("Problem not found")
        if not problem.is_public and not is_admin:
            raise ValueError("Problem not found")
        judge_mode = self._resolve_judge_mode(submission_data, problem)
        judge_code = self._prepare_judge_code(submission_data, problem, judge_mode)
        self._ensure_judge_dispatch_available()

        # Create submission
        submission = Submission(
            id=uuid.uuid4(),
            user_id=user_id,
            problem_id=submission_data.problem_id,
            code=submission_data.code,
            language=submission_data.language,
            status=SubmissionStatus.PENDING,
            is_full_submission=False,
            ip_address=ip_address,
        )
        self.db.add(submission)
        self.db.commit()
        self.db.refresh(submission)

        try:
            self._queue_or_judge_now(
                submission,
                use_hidden=False,
                judge_code=judge_code,
                judge_mode=judge_mode,
                run_testcases=[{"input": item.input} for item in (submission_data.run_testcases or [])] or None,
            )
        except JudgeServiceUnavailableError:
            self._mark_submission_judge_unavailable(submission)
            raise

        return submission

    def _resolve_judge_mode(self, submission_data: SubmissionCreate, problem: Problem) -> str:
        requested_mode = submission_data.judge_mode
        requested_explicitly = requested_mode is not None and "judge_mode" in submission_data.model_fields_set
        problem_mode = str(problem.mode or "").lower()
        supports_acm = problem_mode == "acm" or (problem_mode == "both" and self._problem_has_acm_testcase_view(problem))
        supports_function = bool(getattr(problem, "function_signature", None) or FUNCTION_SIGNATURES.get(str(problem.slug)))

        if requested_mode == "function":
            if supports_function:
                return "function"
            raise ValueError("Function mode is not available for this problem")

        if supports_acm:
            return "acm"
        if not requested_explicitly and supports_function:
            return "function"
        raise ValueError("ACM mode is not available for this problem")

    def _problem_has_acm_testcase_view(self, problem: Problem) -> bool:
        loaded_testcases = getattr(problem, "testcases", None)
        if loaded_testcases:
            testcases = loaded_testcases
        else:
            query = getattr(self.db, "query", None)
            if not callable(query):
                return False
            testcases = query(TestCase).filter(TestCase.problem_id == problem.id).all()
        return any(self._has_io_view(getattr(testcase, "io_metadata_json", None), "acm") for testcase in testcases)

    @staticmethod
    def _has_io_view(raw_metadata: object, mode: str) -> bool:
        if not raw_metadata:
            return False
        try:
            metadata = json.loads(str(raw_metadata))
        except json.JSONDecodeError:
            return False
        if not isinstance(metadata, dict):
            return False
        view = metadata.get(mode)
        return (
            isinstance(view, dict)
            and view.get("input") is not None
            and view.get("output") is not None
        )

    def _prepare_judge_code(self, submission_data: SubmissionCreate, problem: Problem, judge_mode: str) -> str:
        if judge_mode == "function":
            return wrap_function_submission(
                submission_data.code,
                submission_data.language,
                problem.slug,  # type: ignore[arg-type]
                problem.function_signature,  # type: ignore[arg-type]
            )
        return submission_data.code

    def _increment_problem_total_submissions(self, problem: Problem) -> None:
        self.db.execute(
            update(Problem)
            .where(Problem.id == problem.id)
            .values(total_submissions=func.coalesce(Problem.total_submissions, 0) + 1)
            .execution_options(synchronize_session="fetch")
        )
        if not isinstance(self.db, Session):
            problem.total_submissions = int(getattr(problem, "total_submissions", 0) or 0) + 1  # type: ignore[assignment]

    def _increment_problem_accepted_submissions(self, problem: Problem, delta: int, problem_id: object | None = None) -> None:
        target_problem_id = getattr(problem, "id", None) or problem_id
        next_count = func.coalesce(Problem.accepted_submissions, 0) + delta
        if target_problem_id is not None:
            self.db.execute(
                update(Problem)
                .where(Problem.id == target_problem_id)
                .values(accepted_submissions=case((next_count < 0, 0), else_=next_count))
                .execution_options(synchronize_session="fetch")
            )
        if not isinstance(self.db, Session):
            problem.accepted_submissions = max(0, int(getattr(problem, "accepted_submissions", 0) or 0) + delta)  # type: ignore[assignment]

    def _queue_or_judge_now(
        self,
        submission: Submission,
        use_hidden: bool,
        judge_code: str | None = None,
        judge_mode: str = "acm",
        run_testcases: list[dict[str, str]] | None = None,
    ) -> None:
        """Queue a judge task, or execute it inline when policy allows fallback."""
        task = {
            "submission_id": str(submission.id),
            "problem_id": str(submission.problem_id),
            "code": judge_code or submission.code,
            "language": submission.language,
            "use_hidden": use_hidden,
            "judge_mode": judge_mode,
        }
        if run_testcases and not use_hidden:
            task["run_testcases"] = run_testcases

        if settings.JUDGE_ASYNC:
            try:
                self._enqueue_judge_task(task, str(submission.id))
                return
            except Exception as exc:
                if not self._allow_inline_judge_fallback():
                    logger.error("Judge queue unavailable; rejecting submission: %s", exc)
                    raise JudgeServiceUnavailableError(JUDGE_SERVICE_UNAVAILABLE_MESSAGE) from exc
                logger.warning("Judge queue unavailable; running submission inline: %s", exc)
        elif not self._allow_inline_judge_fallback():
            logger.error("Inline judging is disabled outside debug/development mode")
            raise JudgeServiceUnavailableError(JUDGE_SERVICE_UNAVAILABLE_MESSAGE)

        self._run_inline_judge(submission, use_hidden, judge_code, judge_mode, run_testcases)

    def _allow_inline_judge_fallback(self) -> bool:
        if settings.JUDGE_INLINE_FALLBACK is not None:
            return settings.JUDGE_INLINE_FALLBACK
        return settings.DEBUG

    def _ensure_judge_dispatch_available(self) -> None:
        """Reject early when production policy requires a live async worker."""
        if self._allow_inline_judge_fallback():
            return
        if not settings.JUDGE_ASYNC:
            raise JudgeServiceUnavailableError(JUDGE_SERVICE_UNAVAILABLE_MESSAGE)
        try:
            if not queue_service.has_live_worker():
                raise RuntimeError("judge worker heartbeat not found")
        except Exception as exc:
            logger.error("Judge service unavailable before submission creation: %s", exc)
            raise JudgeServiceUnavailableError(JUDGE_SERVICE_UNAVAILABLE_MESSAGE) from exc

    def _enqueue_judge_task(self, task: dict[str, object], submission_id: str) -> None:
        if not queue_service.has_live_worker():
            raise RuntimeError("judge worker heartbeat not found")
        queue_service.push_task(task)
        try:
            queue_service.publish_status(
                submission_id,
                "pending",
                {"status": "pending", "progress": 0},
            )
        except Exception as exc:
            logger.warning("Judge status publish failed after queueing submission %s: %s", submission_id, exc)

    def _run_inline_judge(
        self,
        submission: Submission,
        use_hidden: bool,
        judge_code: str | None = None,
        judge_mode: str = "acm",
        run_testcases: list[dict[str, str]] | None = None,
    ) -> None:
        from backend.worker.tasks.judge_task import JudgeTask

        self.update_submission_status(str(submission.id), SubmissionStatus.JUDGING)
        result = JudgeTask().execute(
            submission_id=str(submission.id),
            problem_id=str(submission.problem_id),
            code=judge_code or submission.code,
            language=submission.language,
            use_hidden=use_hidden,
            db=self.db,
            judge_mode=judge_mode,
            run_testcases=run_testcases,
        )
        self.update_submission_status(
            str(submission.id),
            SubmissionStatus.FINISHED,
            result=result.get("result"),
            error_message=result.get("error_message"),
            execute_time=result.get("execute_time"),
            memory_used=result.get("memory_used"),
            score=result.get("score", 0),
        )

    def _mark_submission_judge_unavailable(self, submission: Submission) -> None:
        try:
            self.update_submission_status(
                str(submission.id),
                SubmissionStatus.FINISHED,
                result=SubmissionResult.SE,
                error_message=JUDGE_SERVICE_UNAVAILABLE_MESSAGE,
            )
        except Exception as exc:
            logger.error("Failed to mark submission %s as judge unavailable: %s", submission.id, exc)

    def get_submission(
        self,
        submission_id: str,
        user_id: str,
        is_admin: bool = False,
    ) -> SubmissionDetail | None:
        """Get submission by ID."""
        query = self.db.query(Submission).filter(Submission.id == submission_id)
        if not is_admin:
            query = query.filter(Submission.user_id == user_id)
        submission = query.first()
        if not submission:
            return None

        return self._to_detail(submission)

    def get_submission_for_judge(self, submission_id: str) -> Submission | None:
        """Get submission for judge worker (without user check)."""
        return (
            self.db.query(Submission)
            .filter(Submission.id == submission_id)
            .first()
        )

    def get_user_submissions(
        self,
        user_id: str,
        page: int = 1,
        page_size: int = 20,
        problem_id: str | None = None,
        language: str | None = None,
        result: str | None = None,
        status: str | None = None,
    ) -> tuple[list[SubmissionListItem], int]:
        """Get user's submissions with filters."""
        query = self.db.query(Submission).filter(Submission.user_id == user_id)

        if problem_id:
            query = query.filter(Submission.problem_id == problem_id)
        if language:
            query = query.filter(Submission.language == language)
        if result:
            query = query.filter(Submission.result == result)  # type: ignore[arg-type]
        if status:
            query = query.filter(Submission.status == status)  # type: ignore[arg-type]

        total = query.count()

        offset = (page - 1) * page_size
        query = query.order_by(Submission.created_at.desc()).offset(offset).limit(page_size)

        submissions = query.all()

        result_list = []
        for s in submissions:
            result_list.append(
                SubmissionListItem(
                    id=str(s.id),
                    problem={
                        "id": str(s.problem.id),
                        "title": s.problem.title,  # type: ignore[arg-type]
                        "slug": s.problem.slug,  # type: ignore[arg-type]
                    },
                    language=s.language,  # type: ignore[arg-type]
                    status=s.status.value,
                    result=s.result.value if s.result else None,
                    error_message=self._safe_submission_error_message(s),  # type: ignore[arg-type]
                    score=s.score,  # type: ignore[arg-type]
                    execute_time=s.execute_time,  # type: ignore[arg-type]
                    created_at=s.created_at.isoformat(),
                )
            )

        return result_list, total

    def update_submission_status(
        self,
        submission_id: str,
        status: SubmissionStatus,
        result=None,
        error_message: str | None = None,
        execute_time: int | None = None,
        memory_used: int | None = None,
        score: int = 0,
    ) -> Submission:
        """Update submission status and result."""
        submission = self.db.query(Submission).filter(Submission.id == submission_id).with_for_update().first()
        if not submission:
            raise ValueError("Submission not found")

        was_accepted = self._submission_is_accepted(submission)
        submission.status = status  # type: ignore[assignment]
        if result is not None:
            submission.result = result  # type: ignore[assignment]
        else:
            submission.result = None  # type: ignore[assignment]
        submission.error_message = error_message  # type: ignore[assignment]
        submission.execute_time = execute_time  # type: ignore[assignment]
        submission.memory_used = memory_used  # type: ignore[assignment]
        submission.score = score  # type: ignore[assignment]

        if status == SubmissionStatus.FINISHED:
            submission.finished_at = utc_now()  # type: ignore[assignment]
        else:
            submission.finished_at = None  # type: ignore[assignment]

        is_accepted = self._submission_is_accepted(submission)
        if is_accepted != was_accepted and bool(getattr(submission, "is_full_submission", True)):
            problem = self.db.query(Problem).filter(Problem.id == submission.problem_id).first()
            if problem:
                delta = 1 if is_accepted else -1
                self._increment_problem_accepted_submissions(problem, delta, submission.problem_id)

        self.db.commit()
        self.db.refresh(submission)

        return submission

    @staticmethod
    def _submission_is_accepted(submission: Submission) -> bool:
        status = submission.status.value if hasattr(submission.status, "value") else submission.status
        result = submission.result.value if hasattr(submission.result, "value") else submission.result
        return status == SubmissionStatus.FINISHED.value and result == SubmissionResult.AC.value

    def _to_detail(self, submission: Submission) -> SubmissionDetail:
        """Convert submission to detail response."""
        return SubmissionDetail(
            id=str(submission.id),
            problem_id=str(submission.problem_id),
            user_id=str(submission.user_id),
            code=submission.code,  # type: ignore[arg-type]
            language=submission.language,  # type: ignore[arg-type]
            status=submission.status.value,
            result=submission.result.value if submission.result else None,
            error_message=self._safe_submission_error_message(submission),  # type: ignore[arg-type]
            execute_time=submission.execute_time,  # type: ignore[arg-type]
            memory_used=submission.memory_used,  # type: ignore[arg-type]
            score=submission.score,  # type: ignore[arg-type]
            created_at=submission.created_at.isoformat(),
            finished_at=submission.finished_at.isoformat() if submission.finished_at else None,
            testcase_results=[
                TestCaseResultResponse(
                    id=str(r.id),
                    testcase_id=str(r.testcase_id) if r.testcase_id else None,
                    status=r.status.value,
                    input=r.input,  # type: ignore[arg-type]
                    expected_output=r.expected_output,  # type: ignore[arg-type]
                    actual_output=r.actual_output,  # type: ignore[arg-type]
                    execute_time=r.execute_time,  # type: ignore[arg-type]
                    memory_used=r.memory_used,  # type: ignore[arg-type]
                    is_hidden=r.is_hidden,  # type: ignore[arg-type]
                )
                for r in sorted(submission.testcase_results, key=lambda item: item.created_at or datetime.min)
            ],
        )

    def _safe_submission_error_message(self, submission: Submission) -> str | None:
        if not submission.error_message:
            return None
        hidden_failed = any(
            result.is_hidden and result.status != SubmissionResult.AC
            for result in getattr(submission, "testcase_results", [])
        )
        if not hidden_failed:
            return submission.error_message  # type: ignore[return-value]
        result_value = submission.result.value if hasattr(submission.result, "value") else str(submission.result or "")
        return HIDDEN_FAILURE_ERROR_MESSAGES.get(result_value.lower(), "Hidden testcase failed.")
