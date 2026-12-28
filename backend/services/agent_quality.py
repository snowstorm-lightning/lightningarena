import json
import re
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from backend.schemas.problem_authoring import AuthoredProblemDraft

QUALITY_DIMENSIONS = (
    "statement_clarity",
    "sample_consistency",
    "test_coverage",
    "solution_correctness",
    "complexity_consistency",
    "visualization_fidelity",
    "safety",
)

QUALITY_WEIGHTS = {
    "statement_clarity": 0.12,
    "sample_consistency": 0.15,
    "test_coverage": 0.18,
    "solution_correctness": 0.25,
    "complexity_consistency": 0.12,
    "visualization_fidelity": 0.08,
    "safety": 0.10,
}


class AgentQualityIssue(BaseModel):
    code: str = Field(min_length=1, max_length=80)
    severity: Literal["info", "minor", "major", "blocking"] = "major"
    message: str = Field(min_length=1, max_length=800)
    evidence: str = Field(default="", max_length=1200)
    repair_target: str = Field(default="draft", max_length=80)


class AgentCriticReport(BaseModel):
    role: Literal["test_designer", "solution_critic"]
    score: int = Field(ge=0, le=100)
    strengths: list[str] = Field(default_factory=list, max_length=20)
    issues: list[AgentQualityIssue] = Field(default_factory=list, max_length=30)
    suggested_repairs: list[str] = Field(default_factory=list, max_length=20)
    missing_boundary_categories: list[str] = Field(default_factory=list, max_length=30)
    confidence: float = Field(default=0.5, ge=0, le=1)


class AgentQualityEvaluation(BaseModel):
    schema_version: str = "1.0"
    overall_score: int = Field(ge=0, le=100)
    decision: Literal["pass", "repair", "reject"]
    confidence: float = Field(default=0.5, ge=0, le=1)
    dimensions: dict[str, int]
    blocking_issues: list[AgentQualityIssue] = Field(default_factory=list, max_length=40)
    suggested_repairs: list[str] = Field(default_factory=list, max_length=30)
    summary: str = Field(default="", max_length=1500)
    deterministic_passed: bool
    evaluator: str = "hybrid"

    @field_validator("dimensions")
    @classmethod
    def normalize_dimensions(cls, value: dict[str, int]) -> dict[str, int]:
        return {
            dimension: max(0, min(int(value.get(dimension, 0)), 100))
            for dimension in QUALITY_DIMENSIONS
        }


def quality_gate_passes(evaluation: AgentQualityEvaluation, *, threshold: int) -> bool:
    return (
        evaluation.deterministic_passed
        and evaluation.decision == "pass"
        and evaluation.overall_score >= threshold
        and not any(
            issue.severity in {"major", "blocking"}
            for issue in evaluation.blocking_issues
        )
    )


def extract_json_object(raw: str) -> dict[str, Any]:
    try:
        value = json.loads(raw)
        return value if isinstance(value, dict) else {}
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", raw, flags=re.DOTALL)
        if not match:
            return {}
        try:
            value = json.loads(match.group(0))
            return value if isinstance(value, dict) else {}
        except json.JSONDecodeError:
            return {}


def deterministic_quality_evaluation(
    authored: AuthoredProblemDraft,
    validation_report: dict[str, Any],
    *,
    threshold: int,
) -> AgentQualityEvaluation:
    deterministic_passed = bool(validation_report.get("passed"))
    public_count = int(validation_report.get("public_sample_count") or len(authored.public_sample_testcases))
    hidden_count = int(validation_report.get("hidden_testcase_count") or len(authored.hidden_testcases))
    checks = [item for item in validation_report.get("checks", []) if isinstance(item, dict)]
    failed_checks = [item for item in checks if not item.get("passed")]

    clarity_parts = [
        bool(authored.title.strip()),
        len(authored.description.strip()) >= 80,
        bool(authored.function_signature) if authored.mode in {"function", "both"} else bool(authored.input_format),
        bool(authored.output_format) if authored.mode in {"acm", "both"} else True,
    ]
    statement_clarity = round(100 * sum(clarity_parts) / len(clarity_parts))
    sample_consistency = 100 if deterministic_passed and public_count >= 1 else (60 if public_count >= 1 else 0)
    target_hidden = 20 if any(tag.lower() in {"design", "ai", "machine-learning", "ml"} for tag in authored.tags) else 30
    coverage_ratio = min(1.0, public_count / 2) * 0.25 + min(1.0, hidden_count / target_hidden) * 0.75
    test_coverage = round(coverage_ratio * 100)
    mutation_testing = validation_report.get("mutation_testing")
    if isinstance(mutation_testing, dict) and mutation_testing.get("score") is not None:
        try:
            mutation_score = max(0.0, min(float(mutation_testing["score"]), 1.0))
            test_coverage = round(test_coverage * 0.55 + mutation_score * 100 * 0.45)
        except (TypeError, ValueError):
            pass
    solution_correctness = 100 if deterministic_passed else 0
    complexity_consistency = 100 if authored.time_complexity.strip() and authored.space_complexity.strip() else 30
    visualization_fidelity = 90 if authored.visualization and len(authored.visualization.steps) >= 2 else 55
    safety = 100
    dimensions = {
        "statement_clarity": statement_clarity,
        "sample_consistency": sample_consistency,
        "test_coverage": test_coverage,
        "solution_correctness": solution_correctness,
        "complexity_consistency": complexity_consistency,
        "visualization_fidelity": visualization_fidelity,
        "safety": safety,
    }
    overall = round(sum(dimensions[name] * QUALITY_WEIGHTS[name] for name in QUALITY_DIMENSIONS))
    issues = [
        AgentQualityIssue(
            code=f"DETERMINISTIC_{str(check.get('name') or 'CHECK').upper()}",
            severity="blocking",
            message=str(check.get("message") or "Deterministic validation failed."),
            evidence="LightningArena deterministic validator",
            repair_target=str(check.get("name") or "draft"),
        )
        for check in failed_checks[:20]
    ]
    if hidden_count < target_hidden:
        issues.append(
            AgentQualityIssue(
                code="INSUFFICIENT_HIDDEN_COVERAGE",
                severity="major",
                message=f"Expected at least {target_hidden} hidden cases for this problem family; found {hidden_count}.",
                evidence=f"public={public_count}, hidden={hidden_count}",
                repair_target="testcases",
            )
        )
    decision: Literal["pass", "repair", "reject"]
    if not deterministic_passed:
        decision = "repair"
    elif overall >= threshold and not any(
        issue.severity in {"major", "blocking"} for issue in issues
    ):
        decision = "pass"
    else:
        decision = "repair"
    return AgentQualityEvaluation(
        overall_score=overall,
        decision=decision,
        confidence=1.0,
        dimensions=dimensions,
        blocking_issues=issues,
        suggested_repairs=[issue.message for issue in issues],
        summary="Deterministic quality gate completed.",
        deterministic_passed=deterministic_passed,
        evaluator="deterministic",
    )


def parse_critic_report(raw: str, role: Literal["test_designer", "solution_critic"]) -> AgentCriticReport:
    data = extract_json_object(raw)
    data["role"] = role
    data.setdefault("score", 50)
    data.setdefault("strengths", [])
    data.setdefault("issues", [])
    data.setdefault("suggested_repairs", [])
    data.setdefault("missing_boundary_categories", [])
    data.setdefault("confidence", 0.5)
    return AgentCriticReport.model_validate(data)


def parse_hybrid_evaluation(
    raw: str,
    deterministic: AgentQualityEvaluation,
    critics: list[AgentCriticReport],
    *,
    threshold: int,
) -> AgentQualityEvaluation:
    data = extract_json_object(raw)
    llm_dimensions = data.get("dimensions") if isinstance(data.get("dimensions"), dict) else {}
    dimensions: dict[str, int] = {}
    for name in QUALITY_DIMENSIONS:
        deterministic_score = deterministic.dimensions[name]
        try:
            llm_score = max(0, min(int(llm_dimensions.get(name, deterministic_score)), 100))
        except (TypeError, ValueError):
            llm_score = deterministic_score
        if name in {"sample_consistency", "solution_correctness", "safety"}:
            dimensions[name] = min(deterministic_score, llm_score)
        else:
            dimensions[name] = round(deterministic_score * 0.4 + llm_score * 0.6)

    overall = round(sum(dimensions[name] * QUALITY_WEIGHTS[name] for name in QUALITY_DIMENSIONS))
    issues = list(deterministic.blocking_issues)
    for critic in critics:
        issues.extend(critic.issues)
    evaluator_issues = data.get("blocking_issues")
    if isinstance(evaluator_issues, list):
        for item in evaluator_issues:
            try:
                issues.append(AgentQualityIssue.model_validate(item))
            except (TypeError, ValueError):
                continue
    deduplicated: dict[tuple[str, str], AgentQualityIssue] = {}
    for issue in issues:
        deduplicated[(issue.code, issue.message)] = issue
    issues = list(deduplicated.values())[:40]
    has_material_issue = any(issue.severity in {"major", "blocking"} for issue in issues)
    requested_decision = str(data.get("decision") or "repair").lower()
    if not deterministic.deterministic_passed or has_material_issue:
        decision: Literal["pass", "repair", "reject"] = "repair"
    elif overall >= threshold and requested_decision == "pass":
        decision = "pass"
    else:
        decision = "repair"
    repairs = [
        str(item)
        for item in data.get("suggested_repairs", [])
        if item is not None and str(item).strip()
    ]
    for critic in critics:
        repairs.extend(critic.suggested_repairs)
    if not repairs:
        repairs = [issue.message for issue in issues]
    try:
        confidence = max(0.0, min(float(data.get("confidence", 0.5)), 1.0))
    except (TypeError, ValueError):
        confidence = 0.5
    return AgentQualityEvaluation(
        overall_score=overall,
        decision=decision,
        confidence=confidence,
        dimensions=dimensions,
        blocking_issues=issues,
        suggested_repairs=list(dict.fromkeys(repairs))[:30],
        summary=str(
            data.get("summary")
            or "Hybrid deterministic and model evaluation completed."
        )[:1500],
        deterministic_passed=deterministic.deterministic_passed,
        evaluator="hybrid",
    )


def sanitized_candidate_context(
    authored: AuthoredProblemDraft,
    validation_report: dict[str, Any],
) -> dict[str, Any]:
    hidden_values = [
        str(value)
        for testcase in authored.hidden_testcases
        for value in (testcase.input, testcase.output)
        if str(value).strip()
    ]

    def redact(value: str | None) -> str | None:
        if value is None:
            return None
        text = str(value)
        for secret in hidden_values:
            text = text.replace(secret, "[hidden]")
        return text

    def redact_value(value: Any) -> Any:
        if isinstance(value, str):
            return redact(value)
        if isinstance(value, list):
            return [redact_value(item) for item in value]
        if isinstance(value, dict):
            return {str(key): redact_value(item) for key, item in value.items()}
        return value

    public_samples = [
        {
            "input": redact(testcase.input),
            "output": redact(testcase.output),
            "explanation": redact(testcase.explanation),
        }
        for testcase in authored.public_sample_testcases
    ]
    safe_validation = {
        "passed": bool(validation_report.get("passed")),
        "summary": validation_report.get("summary"),
        "public_sample_count": validation_report.get("public_sample_count"),
        "hidden_testcase_count": validation_report.get("hidden_testcase_count"),
        "failed_checks": [
            {
                "name": check.get("name"),
                "message": check.get("message"),
            }
            for check in validation_report.get("checks", [])
            if isinstance(check, dict) and not check.get("passed")
        ],
    }
    return {
        "problem": {
            "title": redact(authored.title),
            "description": redact(authored.description),
            "difficulty": authored.difficulty,
            "tags": authored.tags,
            "mode": authored.mode,
            "input_format": redact(authored.input_format),
            "output_format": redact(authored.output_format),
            "function_signature": redact(authored.function_signature),
            "constraints": {
                "time_limit_ms": authored.time_limit,
                "memory_limit_mb": authored.memory_limit,
            },
            "hint": redact(authored.hint),
            "time_complexity": redact(authored.time_complexity),
            "space_complexity": redact(authored.space_complexity),
            "official_solutions": [
                {
                    "language": solution.language,
                    "code": redact(solution.code),
                    "explanation": redact(solution.explanation),
                }
                for solution in authored.official_solutions
            ],
            "visualization": (
                redact_value(authored.visualization.model_dump())
                if authored.visualization
                else None
            ),
            "public_samples": public_samples,
            "hidden_testcase_count": len(authored.hidden_testcases),
        },
        "deterministic_validation": safe_validation,
    }
