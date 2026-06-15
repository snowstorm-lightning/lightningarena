import json
import uuid
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from backend.models import SubmissionResult, SubmissionStatus
from backend.schemas.submission import SubmissionCreate
from backend.services import submission_service as submission_module
from backend.services.submission_service import JudgeServiceUnavailableError, SubmissionService


def test_async_submission_falls_back_inline_when_no_worker_heartbeat(monkeypatch):
    updates = []
    pushed = []

    class FakeService(SubmissionService):
        def update_submission_status(self, submission_id, status, **kwargs):
            updates.append((submission_id, status, kwargs))

    class FakeJudgeTask:
        def execute(self, **kwargs):
            return {
                "result": SubmissionResult.AC,
                "error_message": None,
                "execute_time": 7,
                "memory_used": 16,
                "score": 10,
            }

    monkeypatch.setattr(submission_module.settings, "JUDGE_ASYNC", True)
    monkeypatch.setattr(submission_module.settings, "DEBUG", True)
    monkeypatch.setattr(submission_module.settings, "JUDGE_INLINE_FALLBACK", None)
    monkeypatch.setattr(submission_module.queue_service, "has_live_worker", lambda: False)
    monkeypatch.setattr(submission_module.queue_service, "push_task", lambda task: pushed.append(task))
    monkeypatch.setattr("backend.worker.tasks.judge_task.JudgeTask", FakeJudgeTask)

    service = FakeService(db=SimpleNamespace())
    submission = SimpleNamespace(id="s1", problem_id="p1", code="print(1)", language="python")

    service._queue_or_judge_now(submission, use_hidden=False, judge_code="print(1)")

    assert pushed == []
    assert updates[0][1] == SubmissionStatus.JUDGING
    assert updates[1][1] == SubmissionStatus.FINISHED
    assert updates[1][2]["result"] == SubmissionResult.AC


def test_async_submission_rejects_when_worker_missing_outside_debug(monkeypatch):
    pushed = []

    class FakeJudgeTask:
        def execute(self, **kwargs):
            raise AssertionError("production fallback must not execute inline")

    monkeypatch.setattr(submission_module.settings, "JUDGE_ASYNC", True)
    monkeypatch.setattr(submission_module.settings, "DEBUG", False)
    monkeypatch.setattr(submission_module.settings, "JUDGE_INLINE_FALLBACK", None)
    monkeypatch.setattr(submission_module.queue_service, "has_live_worker", lambda: False)
    monkeypatch.setattr(submission_module.queue_service, "push_task", lambda task: pushed.append(task))
    monkeypatch.setattr("backend.worker.tasks.judge_task.JudgeTask", FakeJudgeTask)

    service = SubmissionService(db=SimpleNamespace())
    submission = SimpleNamespace(id="s1", problem_id="p1", code="print(1)", language="python")

    with pytest.raises(JudgeServiceUnavailableError, match="Judge service unavailable"):
        service._queue_or_judge_now(submission, use_hidden=False, judge_code="print(1)")

    assert pushed == []


def test_inline_fallback_can_be_explicitly_enabled(monkeypatch):
    updates = []

    class FakeService(SubmissionService):
        def update_submission_status(self, submission_id, status, **kwargs):
            updates.append(status)

    class FakeJudgeTask:
        def execute(self, **kwargs):
            return {
                "result": SubmissionResult.AC,
                "error_message": None,
                "execute_time": 7,
                "memory_used": 16,
                "score": 10,
            }

    monkeypatch.setattr(submission_module.settings, "JUDGE_ASYNC", True)
    monkeypatch.setattr(submission_module.settings, "DEBUG", False)
    monkeypatch.setattr(submission_module.settings, "JUDGE_INLINE_FALLBACK", True)
    monkeypatch.setattr(submission_module.queue_service, "has_live_worker", lambda: False)
    monkeypatch.setattr("backend.worker.tasks.judge_task.JudgeTask", FakeJudgeTask)

    service = FakeService(db=SimpleNamespace())
    submission = SimpleNamespace(id="s1", problem_id="p1", code="print(1)", language="python")

    service._queue_or_judge_now(submission, use_hidden=False, judge_code="print(1)")

    assert updates == [SubmissionStatus.JUDGING, SubmissionStatus.FINISHED]


def test_inline_judging_requires_debug_or_explicit_fallback(monkeypatch):
    monkeypatch.setattr(submission_module.settings, "JUDGE_ASYNC", False)
    monkeypatch.setattr(submission_module.settings, "DEBUG", False)
    monkeypatch.setattr(submission_module.settings, "JUDGE_INLINE_FALLBACK", None)

    service = SubmissionService(db=SimpleNamespace())
    submission = SimpleNamespace(id="s1", problem_id="p1", code="print(1)", language="python")

    with pytest.raises(JudgeServiceUnavailableError, match="Judge service unavailable"):
        service._queue_or_judge_now(submission, use_hidden=False, judge_code="print(1)")


def test_regular_user_cannot_submit_private_problem():
    private_problem = SimpleNamespace(id="p1", is_public=False, slug="private", total_submissions=0)
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = private_problem
    service = SubmissionService(db)

    with pytest.raises(ValueError, match="Problem not found"):
        service.create_submission(
            SubmissionCreate(problem_id="p1", code="print(1)", language="python"),
            user_id="u1",
            is_admin=False,
        )

    with pytest.raises(ValueError, match="Problem not found"):
        service.create_run(
            SubmissionCreate(problem_id="p1", code="print(1)", language="python"),
            user_id="u1",
            is_admin=False,
        )


def test_submission_mode_defaults_to_function_for_function_only_problem():
    service = SubmissionService(db=SimpleNamespace())
    problem = SimpleNamespace(
        mode="function",
        slug="echo-value",
        function_signature="def echo_value(value: int) -> int",
    )
    implicit_default = SubmissionCreate(problem_id="p1", code="def echo_value(value): return value", language="python")
    explicit_acm = SubmissionCreate(
        problem_id="p1",
        code="def echo_value(value): return value",
        language="python",
        judge_mode="acm",
    )

    assert service._resolve_judge_mode(implicit_default, problem) == "function"
    with pytest.raises(ValueError, match="ACM mode"):
        service._resolve_judge_mode(explicit_acm, problem)


def test_submission_mode_rejects_function_mode_without_signature():
    service = SubmissionService(db=SimpleNamespace())
    problem = SimpleNamespace(mode="acm", slug="plain-acm", function_signature=None)
    payload = SubmissionCreate(problem_id="p1", code="print(1)", language="python", judge_mode="function")

    with pytest.raises(ValueError, match="Function mode"):
        service._resolve_judge_mode(payload, problem)


def test_submission_mode_rejects_both_mode_acm_without_acm_case_view():
    service = SubmissionService(db=SimpleNamespace())
    problem = SimpleNamespace(
        id="p1",
        mode="both",
        slug="dual-without-acm",
        function_signature="def solve(value: int) -> int",
        testcases=[SimpleNamespace(io_metadata_json=json.dumps({"function": {"input": "1", "output": "1"}}))],
    )
    payload = SubmissionCreate(problem_id="p1", code="print(1)", language="python", judge_mode="acm")

    with pytest.raises(ValueError, match="ACM mode"):
        service._resolve_judge_mode(payload, problem)


def test_submission_mode_accepts_both_mode_acm_with_acm_case_view():
    service = SubmissionService(db=SimpleNamespace())
    problem = SimpleNamespace(
        id="p1",
        mode="both",
        slug="dual-with-acm",
        function_signature="def solve(value: int) -> int",
        testcases=[
            SimpleNamespace(
                io_metadata_json=json.dumps(
                    {
                        "function": {"input": "1", "output": "1"},
                        "acm": {"input": "1\n", "output": "1\n"},
                    }
                )
            )
        ],
    )
    payload = SubmissionCreate(problem_id="p1", code="print(1)", language="python", judge_mode="acm")

    assert service._resolve_judge_mode(payload, problem) == "acm"


def test_create_submission_treats_null_total_count_as_zero(monkeypatch):
    problem = SimpleNamespace(
        id="p1",
        is_public=True,
        slug="plain-acm",
        mode="acm",
        function_signature=None,
        total_submissions=None,
    )
    query = MagicMock()
    query.filter.return_value.first.return_value = problem
    db = MagicMock()
    db.query.return_value = query
    service = SubmissionService(db)
    monkeypatch.setattr(service, "_ensure_judge_dispatch_available", lambda: None)
    monkeypatch.setattr(service, "_queue_or_judge_now", lambda *args, **kwargs: None)

    service.create_submission(
        SubmissionCreate(problem_id="p1", code="print(1)", language="python", judge_mode="acm"),
        user_id="u1",
    )

    assert problem.total_submissions == 1


def test_update_submission_status_clears_stale_error_message():
    submission = SimpleNamespace(
        status=SubmissionStatus.PENDING,
        result=None,
        error_message="stale failure",
        score=0,
    )
    query = MagicMock()
    query.filter.return_value.with_for_update.return_value.first.return_value = submission
    db = MagicMock()
    db.query.return_value = query
    service = SubmissionService(db)

    service.update_submission_status("s1", SubmissionStatus.JUDGING)

    assert submission.status == SubmissionStatus.JUDGING
    assert submission.error_message is None


def test_update_submission_status_accepts_zero_runtime_metrics():
    submission = SimpleNamespace(
        status=SubmissionStatus.PENDING,
        result=None,
        error_message=None,
        execute_time=99,
        memory_used=99,
        score=0,
        finished_at=None,
    )
    query = MagicMock()
    query.filter.return_value.with_for_update.return_value.first.return_value = submission
    db = MagicMock()
    db.query.return_value = query
    service = SubmissionService(db)

    service.update_submission_status(
        "s1",
        SubmissionStatus.FINISHED,
        result=SubmissionResult.WA,
        execute_time=0,
        memory_used=0,
    )

    assert submission.result == SubmissionResult.WA
    assert submission.execute_time == 0
    assert submission.memory_used == 0


def test_update_submission_status_reverts_accepted_count_when_leaving_ac():
    submission = SimpleNamespace(
        id="s1",
        problem_id="p1",
        status=SubmissionStatus.FINISHED,
        result=SubmissionResult.AC,
        error_message=None,
        execute_time=12,
        memory_used=64,
        score=10,
        finished_at=datetime(2026, 1, 1),
    )
    problem = SimpleNamespace(accepted_submissions=3)
    submission_query = MagicMock()
    submission_query.filter.return_value.with_for_update.return_value.first.return_value = submission
    problem_query = MagicMock()
    problem_query.filter.return_value.first.return_value = problem
    db = MagicMock()
    db.query.side_effect = [submission_query, problem_query]
    service = SubmissionService(db)

    service.update_submission_status("s1", SubmissionStatus.JUDGING)

    assert submission.status == SubmissionStatus.JUDGING
    assert submission.result is None
    assert submission.execute_time is None
    assert submission.memory_used is None
    assert submission.finished_at is None
    assert problem.accepted_submissions == 2


def test_update_submission_status_clears_stale_result_when_finished_without_result():
    submission = SimpleNamespace(
        id="s1",
        problem_id="p1",
        status=SubmissionStatus.FINISHED,
        result=SubmissionResult.AC,
        error_message=None,
        execute_time=12,
        memory_used=64,
        score=10,
        finished_at=datetime(2026, 1, 1),
    )
    problem = SimpleNamespace(accepted_submissions=1)
    submission_query = MagicMock()
    submission_query.filter.return_value.with_for_update.return_value.first.return_value = submission
    problem_query = MagicMock()
    problem_query.filter.return_value.first.return_value = problem
    db = MagicMock()
    db.query.side_effect = [submission_query, problem_query]
    service = SubmissionService(db)

    service.update_submission_status("s1", SubmissionStatus.FINISHED)

    assert submission.status == SubmissionStatus.FINISHED
    assert submission.result is None
    assert problem.accepted_submissions == 0


def test_run_only_submission_does_not_update_accepted_count():
    submission = SimpleNamespace(
        id="s1",
        problem_id="p1",
        status=SubmissionStatus.PENDING,
        result=None,
        error_message=None,
        execute_time=None,
        memory_used=None,
        score=0,
        finished_at=None,
        is_full_submission=False,
    )
    submission_query = MagicMock()
    submission_query.filter.return_value.with_for_update.return_value.first.return_value = submission
    db = MagicMock()
    db.query.return_value = submission_query
    service = SubmissionService(db)

    service.update_submission_status("s1", SubmissionStatus.FINISHED, result=SubmissionResult.AC)

    assert submission.result == SubmissionResult.AC
    assert db.query.call_count == 1
    db.execute.assert_not_called()


def test_submission_detail_sanitizes_hidden_failure_error_message():
    service = SubmissionService(db=SimpleNamespace())
    hidden_result = SimpleNamespace(
        id=uuid.uuid4(),
        testcase_id=uuid.uuid4(),
        status=SubmissionResult.RE,
        input=None,
        expected_output=None,
        actual_output=None,
        execute_time=1,
        memory_used=1,
        is_hidden=True,
        created_at=None,
    )
    submission = SimpleNamespace(
        id=uuid.uuid4(),
        problem_id=uuid.uuid4(),
        user_id=uuid.uuid4(),
        code="print(1)",
        language="python",
        status=SubmissionStatus.FINISHED,
        result=SubmissionResult.RE,
        error_message="SECRET_HIDDEN_INPUT SECRET_EXPECTED_OUTPUT SECRET_ACTUAL_OUTPUT",
        execute_time=1,
        memory_used=1,
        score=0,
        created_at=datetime(2026, 1, 1),
        finished_at=datetime(2026, 1, 1),
        testcase_results=[hidden_result],
    )

    detail = service._to_detail(submission)

    assert detail.error_message == "Runtime error on a hidden testcase."
    serialized = str(detail.model_dump())
    assert "SECRET_HIDDEN_INPUT" not in serialized
    assert "SECRET_EXPECTED_OUTPUT" not in serialized
    assert "SECRET_ACTUAL_OUTPUT" not in serialized


def test_submission_list_sanitizes_hidden_failure_error_message():
    hidden_result = SimpleNamespace(
        is_hidden=True,
        status=SubmissionResult.RE,
    )
    submission = SimpleNamespace(
        id=uuid.uuid4(),
        problem=SimpleNamespace(id=uuid.uuid4(), title="Hidden Failure", slug="hidden-failure"),
        language="python",
        status=SubmissionStatus.FINISHED,
        result=SubmissionResult.RE,
        error_message="SECRET_HIDDEN_INPUT SECRET_EXPECTED_OUTPUT SECRET_ACTUAL_OUTPUT",
        score=0,
        execute_time=1,
        created_at=datetime(2026, 1, 1),
        testcase_results=[hidden_result],
    )

    class FakeQuery:
        def filter(self, *args):
            return self

        def count(self):
            return 1

        def order_by(self, *args):
            return self

        def offset(self, value):
            return self

        def limit(self, value):
            return self

        def all(self):
            return [submission]

    service = SubmissionService(db=SimpleNamespace(query=lambda _model: FakeQuery()))

    items, total = service.get_user_submissions(str(uuid.uuid4()))

    assert total == 1
    assert items[0].error_message == "Runtime error on a hidden testcase."
    serialized = str(items[0].model_dump())
    assert "SECRET_HIDDEN_INPUT" not in serialized
    assert "SECRET_EXPECTED_OUTPUT" not in serialized
    assert "SECRET_ACTUAL_OUTPUT" not in serialized
