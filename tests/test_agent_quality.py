import json
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

from backend.schemas.problem_authoring import (
    AuthoredOfficialSolution,
    AuthoredProblemDraft,
    AuthoredTestCase,
)
from backend.scripts.run_agent_quality_benchmark import evaluate_dataset
from backend.services.agent_metrics import build_agent_evaluation_metrics
from backend.services.agent_quality import (
    AgentCriticReport,
    deterministic_quality_evaluation,
    parse_hybrid_evaluation,
    quality_gate_passes,
    sanitized_candidate_context,
)
from backend.services.problem_authoring_agent import ProblemDraftValidationAdapter


def _draft(*, hidden_count: int = 30) -> AuthoredProblemDraft:
    return AuthoredProblemDraft(
        title="Increment an Integer",
        slug_candidate="increment-an-integer",
        description=(
            "Read one integer and print the integer plus one. "
            "The input is guaranteed to fit in a signed 32-bit integer."
        ),
        input_format="One integer n.",
        output_format="Print n + 1.",
        difficulty="easy",
        tags=["math"],
        mode="acm",
        official_solution_language="python",
        official_solution_code="n = int(input())\nprint(n + 1)",
        official_solution_explanation="Read the integer and add one.",
        official_solutions=[
            AuthoredOfficialSolution(
                language="python",
                code="n = int(input())\nprint(n + 1)",
                explanation="Read the integer and add one.",
            )
        ],
        time_complexity="O(1)",
        space_complexity="O(1)",
        public_sample_testcases=[{"input": "1", "output": "2"}],
        hidden_testcases=[
            {"input": str(index), "output": str(index + 1)}
            for index in range(2, hidden_count + 2)
        ],
    )


def _passing_validation(hidden_count: int = 30) -> dict:
    return {
        "passed": True,
        "summary": "validated",
        "checks": [{"name": "official_solution", "passed": True, "message": "ok"}],
        "case_results": [],
        "public_sample_count": 1,
        "hidden_testcase_count": hidden_count,
    }


def test_deterministic_quality_gate_scores_complete_candidate():
    evaluation = deterministic_quality_evaluation(_draft(), _passing_validation(), threshold=80)

    assert evaluation.decision == "pass"
    assert evaluation.deterministic_passed is True
    assert evaluation.overall_score >= 80
    assert evaluation.dimensions["solution_correctness"] == 100


def test_quality_gate_rejects_major_coverage_issue_even_when_score_is_high():
    evaluation = deterministic_quality_evaluation(
        _draft(hidden_count=29),
        _passing_validation(hidden_count=29),
        threshold=80,
    )

    assert evaluation.overall_score >= 80
    assert evaluation.decision == "repair"
    assert quality_gate_passes(evaluation, threshold=80) is False


def test_hybrid_evaluator_cannot_override_deterministic_failure():
    deterministic = deterministic_quality_evaluation(
        _draft(),
        {
            **_passing_validation(),
            "passed": False,
            "checks": [{"name": "official_solution", "passed": False, "message": "wrong answer"}],
        },
        threshold=80,
    )
    raw = json.dumps(
        {
            "overall_score": 100,
            "decision": "pass",
            "confidence": 1,
            "dimensions": {
                "statement_clarity": 100,
                "sample_consistency": 100,
                "test_coverage": 100,
                "solution_correctness": 100,
                "complexity_consistency": 100,
                "visualization_fidelity": 100,
                "safety": 100,
            },
            "blocking_issues": [],
            "suggested_repairs": [],
        }
    )

    result = parse_hybrid_evaluation(
        raw,
        deterministic,
        [AgentCriticReport(role="test_designer", score=100)],
        threshold=80,
    )

    assert result.decision == "repair"
    assert result.deterministic_passed is False
    assert result.dimensions["solution_correctness"] == 0


class IncrementExecutor:
    def execute(self, code, language, input_data, time_limit=1000, memory_limit=256):
        value = int(input_data)
        offset = 0 if "+ 0" in code else 1
        return {
            "status": "ac",
            "output": str(value + offset),
            "execute_time": 1,
            "memory_used": 8,
        }


def test_validation_mutation_score_measures_test_strength():
    draft = _draft(hidden_count=2)
    testcases = [
        {"input": testcase.input, "output": testcase.output, "is_hidden": False}
        for testcase in draft.public_sample_testcases
    ] + [
        {"input": testcase.input, "output": testcase.output, "is_hidden": True}
        for testcase in draft.hidden_testcases
    ]
    validator = ProblemDraftValidationAdapter(
        IncrementExecutor(),
        mutation_testing_enabled=True,
    )

    report = validator.validate(draft, testcases, ["python"])

    assert report["passed"] is True
    assert report["mutation_testing"]["generated"] == 1
    assert report["mutation_testing"]["killed"] == 1
    assert report["mutation_testing"]["score"] == 1.0


def test_agent_metrics_include_repairs_roles_and_human_agreement():
    now = datetime.now()
    run = SimpleNamespace(
        id="run-1",
        created_at=now,
        finished_at=now + timedelta(seconds=12),
    )
    quality_one = SimpleNamespace(
        run_id="run-1",
        step_index=1,
        step_type="quality_gate",
        tool_name="hybrid_quality_gate",
        output_json=json.dumps(
            {
                "passed": False,
                "score": 70,
                "decision": "repair",
                "dimensions": {"test_coverage": 70},
                "blocking_issues": [{"code": "MISSING_EDGE"}],
            }
        ),
    )
    quality_two = SimpleNamespace(
        run_id="run-1",
        step_index=2,
        step_type="quality_gate",
        tool_name="hybrid_quality_gate",
        output_json=json.dumps(
            {
                "passed": True,
                "score": 90,
                "decision": "pass",
                "dimensions": {"test_coverage": 90},
                "blocking_issues": [],
            }
        ),
    )
    human = SimpleNamespace(
        run_id="run-1",
        step_index=3,
        step_type="human_evaluation",
        tool_name="admin_reviewer",
        output_json=json.dumps({"decision": "agree", "score": 90}),
    )

    metrics = build_agent_evaluation_metrics([run], [quality_one, quality_two, human])

    assert metrics.evaluated_runs == 1
    assert metrics.quality_pass_rate == 1.0
    assert metrics.first_pass_rate == 0.0
    assert metrics.average_repair_rounds == 1.0
    assert metrics.average_quality_score == 90
    assert metrics.human_agreement_rate == 1.0
    assert metrics.role_step_counts["hybrid_quality_gate"] == 2


def test_human_override_is_counted_as_disagreement():
    now = datetime.now()
    run = SimpleNamespace(id="run-1", created_at=now, finished_at=now)
    quality = SimpleNamespace(
        run_id="run-1",
        step_index=1,
        step_type="quality_gate",
        tool_name="hybrid_quality_gate",
        output_json=json.dumps(
            {
                "passed": False,
                "score": 76,
                "decision": "repair",
                "dimensions": {},
                "blocking_issues": [],
            }
        ),
    )
    human = SimpleNamespace(
        run_id="run-1",
        step_index=2,
        step_type="human_evaluation",
        tool_name="admin_reviewer",
        output_json=json.dumps({"decision": "override_pass", "score": 90}),
    )

    metrics = build_agent_evaluation_metrics([run], [quality, human])

    assert metrics.human_evaluation_count == 1
    assert metrics.human_agreement_rate == 0.0


def test_versioned_quality_gate_benchmark_passes():
    report = evaluate_dataset(Path("docs/evals/multi-agent-quality-v1.json"))

    assert report["total"] >= 5
    assert report["failed"] == 0


def test_critic_context_redacts_hidden_values_from_all_candidate_fields():
    draft = _draft(hidden_count=0)
    draft.hidden_testcases = [AuthoredTestCase(input="SECRET_INPUT", output="SECRET_OUTPUT")]
    draft.description += " SECRET_INPUT"
    draft.official_solutions[0].code += "\n# SECRET_OUTPUT"

    context = sanitized_candidate_context(draft, _passing_validation(hidden_count=1))
    serialized = json.dumps(context)

    assert "SECRET_INPUT" not in serialized
    assert "SECRET_OUTPUT" not in serialized
    assert "[hidden]" in serialized
