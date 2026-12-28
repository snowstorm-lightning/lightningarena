import hashlib
import json
import re
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from pydantic import ValidationError
from sqlalchemy.orm import Session

from backend.ai.profiles import resolve_ai_config
from backend.ai.prompts import multi_agent, problem_authoring
from backend.ai.providers import (
    AICompletion,
    AIProviderEmptyResponseError,
    AIProviderUnavailableError,
    BaseAIProvider,
    build_provider,
)
from backend.core.code_normalization import normalize_source_code
from backend.core.config import settings
from backend.core.languages import Language
from backend.core.locales import ai_response_language, normalize_locale
from backend.core.time import utc_now
from backend.models import (
    AgentRun,
    AgentStep,
    Difficulty,
    Problem,
    ProblemDraft,
    Solution,
    TestCase,
    User,
)
from backend.sandbox.executor import SandboxExecutor
from backend.schemas.problem_authoring import (
    AgentHumanEvaluationRequest,
    AuthoredOfficialSolution,
    AuthoredProblemDraft,
    AuthoredTestCase,
    AuthoredVisualization,
    ProblemAuthoringRequest,
    ProblemDraftUpdate,
    ProblemImportRequest,
)
from backend.services.acm_views import build_acm_view
from backend.services.agent_quality import (
    AgentCriticReport,
    AgentQualityEvaluation,
    deterministic_quality_evaluation,
    extract_json_object,
    parse_critic_report,
    parse_hybrid_evaluation,
    quality_gate_passes,
    sanitized_candidate_context,
)
from backend.services.function_mode import wrap_function_submission

DEFAULT_AUTHORING_REPAIR_ATTEMPTS = 6
MAX_AUTHORING_REPAIR_ATTEMPTS_LIMIT = 8
DEFAULT_AGENT_QUALITY_THRESHOLD = 82
DEFAULT_AGENT_QUALITY_REPAIR_ATTEMPTS = 2
SLUG_RESERVED_DRAFT_STATUSES = {"draft", "validating", "validated"}
SAFE_RUN_CONTEXT_REDACT_KEYS = {
    "case_results",
    "code",
    "current_code",
    "hidden_testcases",
    "official_solution_code",
    "official_solutions",
    "prompt",
    "raw_material",
    "testcases",
    "testcases_json",
}
SAFE_RUN_CONTEXT_TOKEN_METRIC_KEYS = {"completion_tokens", "prompt_tokens", "reasoning_tokens", "total_tokens"}


class AgentRunFailedError(ValueError):
    def __init__(self, message: str, run_id: str):
        super().__init__(message)
        self.run_id = run_id


class AgentRunProviderUnavailableError(AIProviderUnavailableError):
    def __init__(self, message: str, run_id: str):
        super().__init__(message)
        self.run_id = run_id


def dump_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def load_json(value: str | None, fallback: Any) -> Any:
    if not value:
        return fallback
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return fallback


def authoring_repair_attempts() -> int:
    configured = getattr(settings, "AI_AUTHORING_REPAIR_ATTEMPTS", DEFAULT_AUTHORING_REPAIR_ATTEMPTS)
    try:
        value = int(configured)
    except (TypeError, ValueError):
        value = DEFAULT_AUTHORING_REPAIR_ATTEMPTS
    return max(0, min(value, MAX_AUTHORING_REPAIR_ATTEMPTS_LIMIT))


def agent_quality_threshold() -> int:
    configured = getattr(settings, "AI_AGENT_QUALITY_THRESHOLD", DEFAULT_AGENT_QUALITY_THRESHOLD)
    try:
        value = int(configured)
    except (TypeError, ValueError):
        value = DEFAULT_AGENT_QUALITY_THRESHOLD
    return max(50, min(value, 100))


def agent_quality_repair_attempts() -> int:
    configured = getattr(
        settings,
        "AI_AGENT_QUALITY_REPAIR_ATTEMPTS",
        DEFAULT_AGENT_QUALITY_REPAIR_ATTEMPTS,
    )
    try:
        value = int(configured)
    except (TypeError, ValueError):
        value = DEFAULT_AGENT_QUALITY_REPAIR_ATTEMPTS
    return max(0, min(value, 4))


def normalize_slug(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.strip().lower())
    return slug.strip("-") or "generated-problem"


def normalize_function_call_args(raw: str, parameter_names: list[str]) -> list[Any]:
    """Accept common AI-authored function testcase shapes without exposing values."""

    lines = [line.strip() for line in raw.splitlines() if line.strip()]
    if not lines:
        return []
    try:
        if len(lines) > 1:
            args = [json.loads(line) for line in lines]
            names = [name for name in parameter_names if name not in {"self", "cls"}]
            if names and len(args) != len(names):
                raise ValueError("Function-mode testcase input argument count does not match function_signature.")
            return args
        value = json.loads(lines[0])
    except json.JSONDecodeError as exc:
        raise ValueError("Function-mode testcase input must be valid JSON.") from exc

    names = [name for name in parameter_names if name not in {"self", "cls"}]
    if isinstance(value, dict) and names:
        if all(name in value for name in names):
            args = [value[name] for name in names]
            return args
        args_value = value.get("args")
        if isinstance(args_value, list):
            args = args_value
            if len(args) != len(names):
                raise ValueError("Function-mode testcase input argument count does not match function_signature.")
            return args
        return [value]
    if isinstance(value, list) and len(names) > 1 and len(value) == len(names):
        return value
    args = value if isinstance(value, list) and not names else [value]
    if names and len(args) != len(names):
        raise ValueError("Function-mode testcase input argument count does not match function_signature.")
    return args


class ProblemDraftValidationAdapter:
    """Validates generated drafts through the same sandbox executor used by judging."""

    def __init__(
        self,
        executor: SandboxExecutor | None = None,
        *,
        mutation_testing_enabled: bool | None = None,
    ):
        self.executor = executor or SandboxExecutor()
        configured = bool(getattr(settings, "AI_AGENT_MUTATION_TESTING_ENABLED", True))
        self.mutation_testing_enabled = (
            configured if mutation_testing_enabled is None and executor is None else bool(mutation_testing_enabled)
        )

    def validate(
        self,
        draft: AuthoredProblemDraft,
        testcases: list[dict[str, Any]],
        required_languages: list[str] | None = None,
    ) -> dict[str, Any]:
        checks: list[dict[str, Any]] = []

        def check(name: str, passed: bool, message: str) -> None:
            checks.append({"name": name, "passed": passed, "message": message})

        required_fields = {
            "title": draft.title,
            "description": draft.description,
            "official_solutions": draft.official_solutions,
            "time_complexity": draft.time_complexity,
            "space_complexity": draft.space_complexity,
        }
        for field, value in required_fields.items():
            if isinstance(value, list):
                check(field, bool(value), f"{field} is required")
            else:
                check(field, bool(str(value or "").strip()), f"{field} is required")

        requires_acm = draft.mode in {"acm", "both"}
        requires_function = draft.mode in {"function", "both"}
        if requires_acm:
            check("input_format", bool(str(draft.input_format or "").strip()), "ACM mode requires input_format")
            check("output_format", bool(str(draft.output_format or "").strip()), "ACM mode requires output_format")
        if requires_function:
            check(
                "function_signature",
                bool(str(draft.function_signature or "").strip()),
                "Function mode requires function_signature",
            )

        public_count = sum(1 for testcase in testcases if not testcase["is_hidden"])
        hidden_count = sum(1 for testcase in testcases if testcase["is_hidden"])
        total_count = len(testcases)
        solution_languages = [solution.language for solution in draft.official_solutions]
        missing_languages = sorted(set(required_languages or []) - set(solution_languages))
        check("testcase_count", total_count >= 1, "At least 1 testcase is required")
        check("public_sample_count", public_count >= 1, "At least 1 public sample testcase is required")
        check(
            "official_solution_languages",
            not missing_languages,
            f"Missing official solutions for: {', '.join(missing_languages)}",
        )
        check(
            "non_empty_outputs",
            all(str(testcase.get("output") or "").strip() for testcase in testcases),
            "Every expected output must be non-empty",
        )

        if requires_function and str(draft.function_signature or "").strip():
            try:
                parameter_names = self._function_parameters(draft)
                for testcase in testcases:
                    input_value, _output_value = self._testcase_io_for_mode(testcase, "function")
                    normalize_function_call_args(input_value, parameter_names)
                check(
                    "function_testcase_inputs",
                    True,
                    "Function testcase inputs are valid JSON argument values",
                )
            except ValueError as exc:
                check("function_testcase_inputs", False, str(exc))

        case_results = []
        if all(item["passed"] for item in checks):
            try:
                case_results = self._run_solution(draft, testcases)
            except ValueError as exc:
                case_results = [
                    {
                        "case_index": None,
                        "hidden": None,
                        "passed": False,
                        "status": "se",
                        "error_message": str(exc),
                    }
                ]
        if case_results:
            check(
                "official_solution",
                all(result["passed"] for result in case_results),
                "Official solution must pass every generated testcase",
            )

        mutation_report = {
            "enabled": self.mutation_testing_enabled,
            "eligible": False,
            "generated": 0,
            "killed": 0,
            "survived": 0,
            "score": None,
            "mutants": [],
        }
        if self.mutation_testing_enabled and case_results and all(result["passed"] for result in case_results):
            mutation_report = self._mutation_test(draft, testcases)
            if mutation_report["eligible"] and mutation_report["generated"]:
                threshold = self._mutation_score_threshold()
                check(
                    "mutation_coverage",
                    float(mutation_report["score"] or 0) >= threshold,
                    f"Mutation score must be at least {threshold:.0%}",
                )

        passed = all(item["passed"] for item in checks)
        return {
            "passed": passed,
            "summary": "validated" if passed else "validation_failed",
            "checks": checks,
            "case_results": case_results,
            "case_summary": self._case_summary(case_results),
            "public_sample_count": public_count,
            "hidden_testcase_count": hidden_count,
            "mutation_testing": mutation_report,
        }

    def _mutation_test(
        self,
        draft: AuthoredProblemDraft,
        testcases: list[dict[str, Any]],
    ) -> dict[str, Any]:
        python_solution = next(
            (solution for solution in draft.official_solutions if solution.language == "python"),
            None,
        )
        if python_solution is None:
            return {
                "enabled": True,
                "eligible": False,
                "generated": 0,
                "killed": 0,
                "survived": 0,
                "score": None,
                "mutants": [],
                "reason": "python_official_solution_unavailable",
            }
        execution_mode = self._execution_modes_for_solution(draft, python_solution)[0]
        source = self._solution_code_for_mode(python_solution, execution_mode)
        mutants = self._generate_python_mutants(source)
        outcomes: list[dict[str, Any]] = []
        for mutation_id, mutated_source in mutants:
            killed = self._mutant_is_killed(draft, testcases, mutated_source, execution_mode)
            outcomes.append({"id": mutation_id, "killed": killed})
        killed_count = sum(1 for item in outcomes if item["killed"])
        generated = len(outcomes)
        return {
            "enabled": True,
            "eligible": True,
            "generated": generated,
            "killed": killed_count,
            "survived": generated - killed_count,
            "score": round(killed_count / generated, 4) if generated else None,
            "mutants": outcomes,
            "reason": None if generated else "no_safe_mutation_candidates",
        }

    def _generate_python_mutants(self, source: str) -> list[tuple[str, str]]:
        replacements = (
            ("less_equal_to_less", r"<=", "<"),
            ("greater_equal_to_greater", r">=", ">"),
            ("equality_to_inequality", r"==", "!="),
            ("plus_one_to_plus_zero", r"\+\s*1\b", "+ 0"),
            ("minus_one_to_minus_zero", r"-\s*1\b", "- 0"),
            ("true_to_false", r"\bTrue\b", "False"),
            ("false_to_true", r"\bFalse\b", "True"),
            ("ascending_to_descending", r"sorted\(([^)\n]+)\)", r"sorted(\1, reverse=True)"),
        )
        mutants: list[tuple[str, str]] = []
        seen: set[str] = {source}
        for mutation_id, pattern, replacement in replacements:
            mutated, count = re.subn(pattern, replacement, source, count=1)
            if count and mutated not in seen:
                mutants.append((mutation_id, mutated))
                seen.add(mutated)
            if len(mutants) >= 6:
                break
        return mutants

    def _mutant_is_killed(
        self,
        draft: AuthoredProblemDraft,
        testcases: list[dict[str, Any]],
        source: str,
        execution_mode: str,
    ) -> bool:
        try:
            code = (
                wrap_function_submission(
                    source,
                    "python",
                    draft.slug_candidate or "generated-problem",
                    draft.function_signature,
                )
                if execution_mode == "function"
                else source
            )
        except ValueError:
            return True
        for testcase in testcases:
            input_data, expected_output = self._testcase_io_for_mode(testcase, execution_mode)
            execution = self.executor.execute(
                code=code,
                language="python",
                input_data=input_data,
                time_limit=draft.time_limit,
                memory_limit=draft.memory_limit,
            )
            actual = str(execution.get("output") or "").strip()
            expected = expected_output.strip()
            if execution.get("status") != "ac" or not self._outputs_match(actual, expected):
                return True
        return False

    def _mutation_score_threshold(self) -> float:
        configured = getattr(settings, "AI_AGENT_MUTATION_SCORE_THRESHOLD", 0.6)
        try:
            value = float(configured)
        except (TypeError, ValueError):
            value = 0.6
        return max(0.0, min(value, 1.0))

    def _run_solution(self, draft: AuthoredProblemDraft, testcases: list[dict[str, Any]]) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        for solution in draft.official_solutions:
            language = solution.language
            for execution_mode in self._execution_modes_for_solution(draft, solution):
                source_code = self._solution_code_for_mode(solution, execution_mode)
                try:
                    code = (
                        wrap_function_submission(
                            source_code,
                            language,
                            draft.slug_candidate or "generated-problem",
                            draft.function_signature,
                        )
                        if execution_mode == "function"
                        else source_code
                    )
                except ValueError as exc:
                    results.append(
                        {
                            "case_index": None,
                            "hidden": None,
                            "solution_language": language,
                            "execution_mode": execution_mode,
                            "problem_mode": draft.mode,
                            "validation_mode": self._validation_mode_label(draft, solution, execution_mode),
                            "passed": False,
                            "status": "se",
                            "error_message": str(exc),
                        }
                    )
                    continue
                for index, testcase in enumerate(testcases, start=1):
                    input_data, expected_output = self._testcase_io_for_mode(testcase, execution_mode)
                    execution = self.executor.execute(
                        code=code,
                        language=language,
                        input_data=input_data,
                        time_limit=draft.time_limit,
                        memory_limit=draft.memory_limit,
                    )
                    actual = str(execution.get("output") or "").strip()
                    expected = expected_output.strip()
                    status_value = execution.get("status") or "se"
                    passed = status_value == "ac" and self._outputs_match(actual, expected)
                    results.append(
                        {
                            "case_index": index,
                            "hidden": bool(testcase["is_hidden"]),
                            "solution_language": language,
                            "execution_mode": execution_mode,
                            "problem_mode": draft.mode,
                            "validation_mode": self._validation_mode_label(draft, solution, execution_mode),
                            "passed": passed,
                            "status": "ac" if passed else status_value if status_value != "ac" else "wa",
                            "execute_time": execution.get("execute_time", 0),
                            "memory_used": execution.get("memory_used", 0),
                            "error_message": self._safe_case_error(status_value, passed),
                        }
                    )
        return results

    def _execution_modes_for_solution(self, draft: AuthoredProblemDraft, solution: AuthoredOfficialSolution) -> list[str]:
        if draft.mode == "function":
            return ["function"]
        if draft.mode == "acm":
            return ["acm"]
        return ["acm", "function"] if solution.acm_code else ["function"]

    def _solution_code_for_mode(self, solution: AuthoredOfficialSolution, execution_mode: str) -> str:
        if execution_mode == "acm" and solution.acm_code:
            return solution.acm_code
        if execution_mode == "function" and solution.function_code:
            return solution.function_code
        return solution.code

    def _validation_mode_label(
        self,
        draft: AuthoredProblemDraft,
        solution: AuthoredOfficialSolution,
        execution_mode: str,
    ) -> str:
        if (
            draft.mode == "both"
            and execution_mode == "function"
            and self._execution_modes_for_solution(draft, solution) == ["function"]
        ):
            return "canonical_function"
        return execution_mode

    def _testcase_io_for_mode(self, testcase: dict[str, Any], execution_mode: str) -> tuple[str, str]:
        metadata = testcase.get("io_metadata")
        if isinstance(metadata, dict):
            view = metadata.get(execution_mode)
            if isinstance(view, dict):
                input_value = view.get("input")
                output_value = view.get("output")
                if input_value is not None and output_value is not None:
                    return str(input_value), str(output_value)
        return str(testcase["input"]), str(testcase["output"])

    def _function_name(self, draft: AuthoredProblemDraft) -> str:
        signature = draft.function_signature or ""
        match = re.search(r"def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(", signature)
        if match:
            return match.group(1)
        match = re.search(r"def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(", draft.official_solution_code)
        if match:
            return match.group(1)
        raise ValueError("Function mode requires a Python def function signature")

    def _function_parameters(self, draft: AuthoredProblemDraft) -> list[str]:
        signature = draft.function_signature or ""
        function_name = self._function_name(draft)
        match = re.search(rf"def\s+{re.escape(function_name)}\s*\((?P<params>.*?)\)", signature, re.DOTALL)
        if not match:
            match = re.search(rf"def\s+{re.escape(function_name)}\s*\((?P<params>.*?)\)", draft.official_solution_code, re.DOTALL)
        if not match:
            raise ValueError("Function mode requires a parseable Python function signature")
        names: list[str] = []
        for item in self._split_signature_parameters(match.group("params")):
            cleaned = item.strip()
            if not cleaned or cleaned.startswith("*"):
                continue
            name = cleaned.split(":", 1)[0].split("=", 1)[0].strip()
            if name and re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", name):
                names.append(name)
        return names

    def _split_signature_parameters(self, params: str) -> list[str]:
        parts: list[str] = []
        start = 0
        depth = 0
        for index, char in enumerate(params):
            if char in "([{":
                depth += 1
            elif char in ")]}" and depth:
                depth -= 1
            elif char == "," and depth == 0:
                parts.append(params[start:index])
                start = index + 1
        parts.append(params[start:])
        return parts

    def _outputs_match(self, actual_output: str, expected_output: str) -> bool:
        if actual_output == expected_output:
            return True
        actual_is_json, actual_json = self._json_value(actual_output)
        expected_is_json, expected_json = self._json_value(expected_output)
        if expected_is_json and isinstance(expected_json, str) and actual_output == expected_json:
            return True
        if actual_is_json and isinstance(actual_json, str) and expected_output == actual_json:
            return True
        if actual_is_json and expected_is_json:
            return actual_json == expected_json
        return False

    def _json_value(self, value: str) -> tuple[bool, Any]:
        try:
            return True, json.loads(value)
        except json.JSONDecodeError:
            return False, None

    def _safe_case_error(self, status_value: Any, passed: bool) -> str | None:
        if passed:
            return None
        status = str(status_value or "se").upper()
        if status == "AC":
            return "Official solution output did not match expected output during validation."
        return f"Official solution returned {status} during validation."

    def _case_summary(self, case_results: list[dict[str, Any]]) -> dict[str, Any]:
        failed = [result for result in case_results if not result.get("passed")]
        return {
            "total": len(case_results),
            "failed": len(failed),
            "failed_public": sum(1 for result in failed if result.get("hidden") is False),
            "failed_hidden": sum(1 for result in failed if result.get("hidden") is True),
            "failed_statuses": sorted({str(result.get("status") or "unknown") for result in failed}),
        }


class ProblemAuthoringAgentService:
    def __init__(
        self,
        db: Session,
        provider: BaseAIProvider | None = None,
        validator: ProblemDraftValidationAdapter | None = None,
        *,
        multi_agent_enabled: bool | None = None,
    ):
        self.db = db
        self.provider = provider
        self.validator = validator or ProblemDraftValidationAdapter()
        configured = bool(getattr(settings, "AI_MULTI_AGENT_ENABLED", True))
        # Explicit provider injection is primarily used by focused unit tests and
        # integrations that expect one completion per action. They can opt in by
        # passing multi_agent_enabled=True with a role-aware provider.
        self.multi_agent_enabled = configured if multi_agent_enabled is None and provider is None else bool(
            multi_agent_enabled
        )

    def create_draft(
        self,
        payload: ProblemAuthoringRequest,
        current_user: User,
        *,
        agent_session_id: str | None = None,
        existing_run: AgentRun | None = None,
    ) -> tuple[ProblemDraft, AgentRun]:
        return self._create_draft_from_model(
            payload,
            current_user,
            run_type="problem_authoring",
            system_prompt=problem_authoring.SYSTEM_PROMPT,
            prompt_builder=problem_authoring.build_prompt,
            model_step_type="model_call",
            source_metadata={"kind": "generated"},
            plan_items=[
                "generate structured draft",
                "validate fields and testcase counts",
                "repair draft at most twice if validation fails",
                "run official solution",
                "persist final draft",
            ],
            agent_session_id=agent_session_id,
            existing_run=existing_run,
        )

    def create_import_draft(
        self,
        payload: ProblemImportRequest,
        current_user: User,
        *,
        agent_session_id: str | None = None,
        existing_run: AgentRun | None = None,
    ) -> tuple[ProblemDraft, AgentRun]:
        source_metadata = {
            "kind": "imported",
            "source_url": payload.source_url,
            "raw_material": payload.raw_material,
            "raw_material_length": len(payload.raw_material),
            "import_notes": payload.import_notes,
            "rewrite_policy": "rewrite",
        }
        structured_draft = self._structured_import_candidate(payload)
        if structured_draft is not None:
            return self._create_draft_from_structured_import(
                payload,
                current_user,
                source_metadata,
                structured_draft,
                agent_session_id=agent_session_id,
                existing_run=existing_run,
            )
        return self._create_import_draft_from_model(
            payload,
            current_user,
            source_metadata,
            agent_session_id=agent_session_id,
            existing_run=existing_run,
        )

    def _create_import_draft_from_model(
        self,
        payload: ProblemImportRequest,
        current_user: User,
        source_metadata: dict[str, Any],
        *,
        agent_session_id: str | None = None,
        existing_run: AgentRun | None = None,
    ) -> tuple[ProblemDraft, AgentRun]:
        return self._create_draft_from_model(
            payload,
            current_user,
            run_type="problem_import",
            system_prompt=problem_authoring.IMPORT_SYSTEM_PROMPT,
            prompt_builder=problem_authoring.build_import_prompt,
            model_step_type="extract_rewrite",
            source_metadata=source_metadata,
            plan_items=[
                "extract problem intent, examples, constraints, and solution clues",
                "rewrite statement, explanations, and official solutions",
                "adapt inputs and outputs to LightningArena mode",
                "repair draft at most twice if validation fails",
                "persist final draft",
            ],
            agent_session_id=agent_session_id,
            existing_run=existing_run,
        )

    def enqueue_draft_run(
        self,
        payload: ProblemAuthoringRequest | ProblemImportRequest,
        current_user: User,
        run_type: str,
        *,
        agent_session_id: str | None = None,
        parent_run_id: str | None = None,
        retry_guidance: str | None = None,
    ) -> AgentRun:
        run_id = uuid.uuid4()
        session_id = agent_session_id or str(run_id)
        run_input = payload.model_dump()
        run_input["agent_session_id"] = session_id
        if parent_run_id:
            run_input["parent_run_id"] = parent_run_id
        if retry_guidance:
            run_input["retry_guidance"] = retry_guidance[:500]
        run = AgentRun(
            id=run_id,
            run_type=run_type,
            status="running",
            input_json=dump_json(run_input),
            output_json=dump_json({"agent_session_id": session_id}),
            model_profile=payload.model_profile,
            locale=payload.locale,
            created_by=current_user.id,
        )
        self.db.add(run)
        self.db.commit()
        self.db.refresh(run)
        return run

    def _create_draft_from_structured_import(
        self,
        payload: ProblemImportRequest,
        current_user: User,
        source_metadata: dict[str, Any],
        authored: AuthoredProblemDraft,
        *,
        agent_session_id: str | None = None,
        existing_run: AgentRun | None = None,
    ) -> tuple[ProblemDraft, AgentRun]:
        run = existing_run
        if run is None:
            run_id = uuid.uuid4()
            session_id = agent_session_id or str(run_id)
            run_input = payload.model_dump()
            run_input["agent_session_id"] = session_id
            run = AgentRun(
                id=run_id,
                run_type="problem_import",
                status="running",
                input_json=dump_json(run_input),
                output_json="{}",
                model_profile=payload.model_profile,
                locale=payload.locale,
                created_by=current_user.id,
            )
            self.db.add(run)
        else:
            run_input = {**payload.model_dump(), **load_json(run.input_json, {})}
            session_id = str(run_input.get("agent_session_id") or agent_session_id or run.id)
            run_input["agent_session_id"] = session_id
            run.input_json = dump_json(run_input)
            run.output_json = dump_json({**load_json(run.output_json, {}), "agent_session_id": session_id})
            run.status = "running"
            run.error_message = None
            run.finished_at = None
        self.db.flush()
        self._add_step(
            run,
            "plan",
            "problem_authoring_agent",
            {
                "topic": payload.topic,
                "mode": payload.mode,
                "target_languages": payload.requested_languages(),
                "source_kind": source_metadata.get("kind"),
                "raw_material_length": source_metadata.get("raw_material_length"),
            },
            {
                "plan": [
                    "parse structured imported statement",
                    "extract public samples and provided official solution",
                    "validate parsed samples against the provided official solution",
                    "hand off to model import for statement rewrite and solution review",
                ],
                "strategy": "structured_import_preflight",
            },
            "succeeded",
        )
        self._commit_trace(run)

        try:
            authored = self._prepare_authored_draft(authored, payload)
            authored, effective_languages, language_warnings = self._effective_structured_import_languages(
                authored,
                payload.requested_languages(),
            )
            slug = self._unique_slug(authored.slug_candidate or authored.title)
            testcases = self._testcases(authored)
            self._add_step(
                run,
                "extract_rewrite",
                "structured_import_parser",
                {
                    "raw_material_length": len(payload.raw_material),
                    "requested_mode": payload.mode,
                    "requested_languages": payload.requested_languages(),
                },
                {
                    "title": authored.title,
                    "slug_candidate": authored.slug_candidate,
                    "public_sample_count": len(authored.public_sample_testcases),
                    "hidden_testcase_count": len(authored.hidden_testcases),
                    "official_solution_languages": [solution.language for solution in authored.official_solutions],
                    "effective_languages": effective_languages,
                    "language_warnings": language_warnings,
                },
                "succeeded",
            )
            self._commit_trace(run)

            validation_report = self.validator.validate(authored, testcases, effective_languages)
            self._add_step(
                run,
                "validation",
                self.validator.__class__.__name__,
                {
                    "slug": slug,
                    "case_count": len(testcases),
                    "attempt": 1,
                    "strategy": "structured_import",
                    "requested_languages": payload.requested_languages(),
                    "effective_languages": effective_languages,
                },
                {
                    **self._validation_step_output(validation_report),
                    "attempt": 1,
                    "language_warnings": language_warnings,
                },
                "succeeded" if validation_report["passed"] else "failed",
                None if validation_report["passed"] else "Draft validation failed",
            )
            self._commit_trace(run)

            self._add_step(
                run,
                "fallback",
                "problem_authoring_agent",
                {
                    "strategy": "structured_import_preflight",
                    "requested_mode": payload.mode,
                    "requested_languages": payload.requested_languages(),
                },
                {
                    "reason": "model_rewrite_required",
                    "preflight_validation": self._validation_step_output(validation_report),
                    "language_warnings": language_warnings,
                },
                "succeeded",
            )
            self._commit_trace(run)
            return self._create_import_draft_from_model(
                payload.model_copy(
                    update={
                        "import_notes": self._structured_import_preflight_notes(
                            payload.import_notes,
                            authored,
                            validation_report,
                            effective_languages,
                            language_warnings,
                        )
                    }
                ),
                current_user,
                {
                    **source_metadata,
                    "structured_import_preflight": {
                        "validation": self._validation_step_output(validation_report),
                        "effective_languages": effective_languages,
                        "language_warnings": language_warnings,
                    },
                },
                agent_session_id=session_id,
                existing_run=run,
            )
        except (ValidationError, ValueError) as exc:
            self._fail_run(run, str(exc), "validation")
            raise AgentRunFailedError(str(exc), str(run.id)) from exc

    def _structured_import_preflight_notes(
        self,
        import_notes: str | None,
        authored: AuthoredProblemDraft,
        validation_report: dict[str, Any],
        effective_languages: list[str],
        language_warnings: list[str],
    ) -> str:
        summary = {
            "kind": "structured_import_preflight",
            "title": authored.title,
            "public_sample_count": len(authored.public_sample_testcases),
            "hidden_testcase_count": len(authored.hidden_testcases),
            "official_solution_languages": [solution.language for solution in authored.official_solutions],
            "effective_languages": effective_languages,
            "validation": self._validation_step_output(validation_report),
            "language_warnings": language_warnings,
            "instruction": (
                "Use this as a preflight signal only. Rewrite the final statement and solution explanation, "
                "reconcile source inaccuracies, and choose an efficient official solution for the constraints."
            ),
        }
        prefix = (import_notes or "").strip()
        note = "Structured preflight summary: " + dump_json(summary)
        combined = f"{prefix}\n\n{note}" if prefix else note
        return combined[:2000]

    def _structured_import_candidate(self, payload: ProblemImportRequest) -> AuthoredProblemDraft | None:
        raw = payload.raw_material
        if payload.mode != "acm":
            return None
        samples = self._extract_chinese_samples(raw)
        code = self._extract_python_code(raw)
        if not samples or not code:
            return None
        title = payload.topic or self._first_nonempty_line(raw) or "Imported ACM Problem"
        description = self._import_statement_body(raw)
        solution_explanation = (
            self._extract_solution_explanation(raw)
            or "The official solution follows the algorithm described in the imported explanation."
        )
        return AuthoredProblemDraft(
            title=title,
            slug_candidate=normalize_slug(title),
            description=description,
            input_format=self._extract_chinese_section(raw, "输入描述", ["输出描述", "样例"]) or "Read input from stdin as described in the statement.",
            output_format=self._extract_chinese_section(raw, "输出描述", ["样例", "题解"]) or "Print the required answer.",
            function_signature=None,
            difficulty=payload.difficulty,
            tags=payload.tags or ["Implementation"],
            mode=payload.mode,
            time_limit=2000,
            memory_limit=256,
            hint=self._extract_chinese_section(raw, "提示", ["样例", "题解", "解法", "Python 代码"])
            or "参考题解中的状态和数据结构设计，先保证样例与边界条件通过。",
            official_solution_language="python",
            official_solution_code=code,
            official_solution_explanation=solution_explanation,
            official_solutions=[
                AuthoredOfficialSolution(
                    language="python",
                    code=code,
                    explanation=solution_explanation,
                )
            ],
            time_complexity=self._extract_complexity(raw, "time")
            or "Refer to the imported official solution explanation.",
            space_complexity=self._extract_complexity(raw, "space")
            or "Refer to the imported official solution explanation.",
            public_sample_testcases=[
                AuthoredTestCase(input=sample["input"], output=sample["output"], explanation=sample.get("explanation"))
                for sample in samples
            ],
            hidden_testcases=[],
            validation_notes="Structured import parsed public samples and the provided Python official solution without a model call.",
        )

    def _extract_chinese_samples(self, raw: str) -> list[dict[str, str | None]]:
        normalized = raw.replace("\r\n", "\n").replace("\r", "\n")
        matches = list(re.finditer(r"(?m)^样例\s*\d+\s*$", normalized))
        samples: list[dict[str, str | None]] = []
        for index, match in enumerate(matches):
            end = matches[index + 1].start() if index + 1 < len(matches) else len(normalized)
            block = normalized[match.end() : end]
            if "题解" in block:
                block = block.split("题解", 1)[0]
            input_match = re.search(r"输入[:：]?\s*\n(?P<input>.*?)(?=\n输出[:：]?\s*\n)", block, re.DOTALL)
            output_match = re.search(r"输出[:：]?\s*\n(?P<output>.*?)(?=\n样例解释|\Z)", block, re.DOTALL)
            if not input_match or not output_match:
                continue
            explanation = None
            explanation_match = re.search(r"样例解释\s*\n(?P<explanation>.*)\Z", block, re.DOTALL)
            if explanation_match:
                explanation = explanation_match.group("explanation").strip() or None
            samples.append(
                {
                    "input": input_match.group("input").strip(),
                    "output": output_match.group("output").strip(),
                    "explanation": explanation,
                }
            )
        return samples

    def _extract_python_code(self, raw: str) -> str | None:
        normalized = raw.replace("\r\n", "\n").replace("\r", "\n")
        marker = re.search(r"(Python\s*代码|Python代码|参考代码|代码实现)", normalized, re.IGNORECASE)
        tail = normalized[marker.end() :] if marker else normalized
        fenced = re.search(r"```(?:python)?\s*\n(?P<code>.*?)(?:\n```|\Z)", tail, re.DOTALL | re.IGNORECASE)
        if fenced:
            return normalize_source_code(fenced.group("code"))
        if not marker:
            return None
        lines = tail.splitlines()
        start = 0
        for index, line in enumerate(lines):
            stripped = line.strip()
            if stripped.startswith(("import ", "from ", "def ", "class ", "#")):
                start = index
                break
        code_lines: list[str] = []
        for line in lines[start:]:
            if re.match(r"^\s*-{5,}\s*$", line):
                break
            code_lines.append(line)
        code = "\n".join(code_lines).strip()
        return normalize_source_code(code) if code else None

    def _extract_solution_explanation(self, raw: str) -> str | None:
        normalized = raw.replace("\r\n", "\n").replace("\r", "\n")
        for title in ["题解", "解法", "算法思路", "思路"]:
            match = re.search(
                rf"(?ms)^{re.escape(title)}[^\n]*\n(?P<body>.*?)(?=\n(?:Python\s*代码|Python代码|参考代码|代码实现)|\Z)",
                normalized,
            )
            if match:
                body = match.group("body").strip()
                if body:
                    return body
        return None

    def _extract_complexity(self, raw: str, kind: str) -> str | None:
        normalized = raw.replace("\r\n", "\n").replace("\r", "\n")
        labels = ["时间复杂度", "总时间复杂度", "Time complexity"] if kind == "time" else [
            "空间复杂度",
            "总空间复杂度",
            "Space complexity",
        ]
        for label in labels:
            match = re.search(rf"(?im)^\s*(?:[-*]\s*)?{re.escape(label)}\s*[:：]\s*(?P<value>.+?)\s*$", normalized)
            if match:
                value = re.sub(r"\s+", " ", match.group("value").strip())
                value = value.strip("` ")
                return value.rstrip("。；;") or None
        return None

    def _extract_chinese_section(self, raw: str, start_title: str, end_titles: list[str]) -> str | None:
        normalized = raw.replace("\r\n", "\n").replace("\r", "\n")
        start_match = re.search(rf"(?m)^{re.escape(start_title)}\s*$", normalized)
        if not start_match:
            return None
        end_pattern = "|".join(re.escape(title) for title in end_titles)
        end_match = re.search(rf"(?m)^({end_pattern})\b", normalized[start_match.end() :])
        end = start_match.end() + end_match.start() if end_match else len(normalized)
        return normalized[start_match.end() : end].strip() or None

    def _first_nonempty_line(self, raw: str) -> str | None:
        for line in raw.splitlines():
            stripped = line.strip()
            if stripped:
                return stripped
        return None

    def _import_statement_body(self, raw: str) -> str:
        normalized = raw.replace("\r\n", "\n").replace("\r", "\n")
        body = normalized.split("题解", 1)[0].strip()
        return body or normalized[:6000].strip()

    def _create_draft_from_model(
        self,
        payload: ProblemAuthoringRequest | ProblemImportRequest,
        current_user: User,
        *,
        run_type: str,
        system_prompt: str,
        prompt_builder: Callable[[dict[str, Any]], str],
        model_step_type: str,
        source_metadata: dict[str, Any],
        plan_items: list[str],
        agent_session_id: str | None = None,
        existing_run: AgentRun | None = None,
    ) -> tuple[ProblemDraft, AgentRun]:
        run = existing_run
        if run is None:
            run_id = uuid.uuid4()
            session_id = agent_session_id or str(run_id)
            run_input = payload.model_dump()
            run_input["agent_session_id"] = session_id
            run = AgentRun(
                id=run_id,
                run_type=run_type,
                status="running",
                input_json=dump_json(run_input),
                output_json="{}",
                model_profile=payload.model_profile,
                locale=payload.locale,
                created_by=current_user.id,
            )
            self.db.add(run)
        else:
            run_input = {**payload.model_dump(), **load_json(run.input_json, {})}
            session_id = str(run_input.get("agent_session_id") or agent_session_id or run.id)
            run_input["agent_session_id"] = session_id
            run.input_json = dump_json(run_input)
            run.output_json = dump_json({**load_json(run.output_json, {}), "agent_session_id": session_id})
            run.status = "running"
            run.error_message = None
            run.finished_at = None
        self.db.flush()

        self._add_step(
            run,
            "plan",
            "problem_authoring_agent",
            {
                "topic": getattr(payload, "topic", None),
                "mode": payload.mode,
                "target_languages": payload.requested_languages(),
                "source_kind": source_metadata.get("kind"),
                "raw_material_length": source_metadata.get("raw_material_length"),
            },
            {
                "plan": plan_items,
                "max_repair_attempts": authoring_repair_attempts(),
                "max_quality_repair_attempts": agent_quality_repair_attempts(),
            },
            "succeeded",
        )
        self._commit_trace(run)

        try:
            authored: AuthoredProblemDraft | None = None
            testcases: list[dict[str, Any]] = []
            validation_report: dict[str, Any] | None = None
            agent_plan = self._run_requirements_planner(payload, run) if self.multi_agent_enabled else None
            repair_context: dict[str, Any] | None = (
                {
                    "kind": "multi_agent_plan",
                    "instruction": "Follow this independent requirements plan while producing the complete draft.",
                    "plan": agent_plan,
                }
                if agent_plan
                else None
            )
            last_parse_error: ValueError | None = None
            total_attempts = authoring_repair_attempts() + 1
            quality_repair_count = 0

            for attempt in range(1, total_attempts + 1):
                model_input = {
                    "model_profile": payload.model_profile,
                    "locale": payload.locale,
                    "attempt": attempt,
                    "repair_attempt": max(attempt - 1, 0),
                }
                try:
                    completion = self._call_model_completion(payload, repair_context, system_prompt, prompt_builder)
                    raw = completion.content
                    self._add_step(
                        run,
                        model_step_type,
                        (
                            "repair_agent"
                            if self.multi_agent_enabled and attempt > 1
                            else "author_agent"
                            if self.multi_agent_enabled
                            else "ai_provider.complete_json"
                        ),
                        model_input,
                        {**completion.metadata, "raw_length": len(raw), "attempt": attempt},
                        "succeeded",
                    )
                    self._commit_trace(run)
                except AIProviderEmptyResponseError as exc:
                    last_parse_error = ValueError(str(exc))
                    self._add_step(
                        run,
                        model_step_type,
                        (
                            "repair_agent"
                            if self.multi_agent_enabled and attempt > 1
                            else "author_agent"
                            if self.multi_agent_enabled
                            else "ai_provider.complete_json"
                        ),
                        model_input,
                        {**exc.metadata, "raw_length": 0, "attempt": attempt},
                        "failed",
                        str(exc),
                    )
                    self._commit_trace(run)
                    if attempt >= total_attempts:
                        raise last_parse_error from exc
                    repair_context = self._provider_repair_context(payload, str(exc), exc.metadata, attempt)
                    continue
                try:
                    authored = self._prepare_authored_draft(self._parse_model_response(raw), payload)
                except ValueError as exc:
                    last_parse_error = exc
                    self._add_step(
                        run,
                        "validation",
                        "pydantic",
                        {"attempt": attempt, "case_count": 0},
                        {"passed": False, "summary": "schema_validation_failed", "attempt": attempt},
                        "failed",
                        str(exc),
                    )
                    self._commit_trace(run)
                    if attempt >= total_attempts:
                        raise exc
                    repair_context = self._schema_repair_context(payload, str(exc), attempt)
                    continue

                slug = self._unique_slug(authored.slug_candidate or authored.title)
                testcases = self._testcases(authored)
                deterministic_report = self.validator.validate(authored, testcases, payload.requested_languages())
                self._add_step(
                    run,
                    "validation",
                    self.validator.__class__.__name__,
                    {"slug": slug, "case_count": len(testcases), "attempt": attempt},
                    {**self._validation_step_output(deterministic_report), "attempt": attempt},
                    "succeeded" if deterministic_report["passed"] else "failed",
                    None if deterministic_report["passed"] else "Draft validation failed",
                )
                self._commit_trace(run)

                quality_evaluation, critic_reports = self._evaluate_candidate_quality(
                    payload,
                    run,
                    authored,
                    deterministic_report,
                    attempt,
                )
                quality_passed = quality_gate_passes(
                    quality_evaluation,
                    threshold=agent_quality_threshold(),
                )
                validation_report = {
                    **deterministic_report,
                    "passed": quality_passed,
                    "deterministic_passed": bool(deterministic_report["passed"]),
                    "summary": (
                        deterministic_report.get("summary")
                        if quality_passed
                        else "quality_gate_failed"
                    ),
                    "quality_evaluation": quality_evaluation.model_dump(),
                    "critic_reports": [report.model_dump() for report in critic_reports],
                    "workflow": {
                        "version": "multi-agent-v1" if self.multi_agent_enabled else "single-agent-compatible",
                        "roles": (
                            [
                                "requirements_planner",
                                "author",
                                "test_designer",
                                "solution_critic",
                                "quality_evaluator",
                                "repairer",
                            ]
                            if self.multi_agent_enabled
                            else ["author", "deterministic_validator"]
                        ),
                    },
                }
                self._add_step(
                    run,
                    "quality_gate",
                    "hybrid_quality_gate",
                    {
                        "attempt": attempt,
                        "threshold": agent_quality_threshold(),
                        "deterministic_passed": bool(deterministic_report["passed"]),
                    },
                    {
                        "attempt": attempt,
                        "passed": quality_passed,
                        "score": quality_evaluation.overall_score,
                        "decision": quality_evaluation.decision,
                        "dimensions": quality_evaluation.dimensions,
                        "blocking_issues": [
                            issue.model_dump() for issue in quality_evaluation.blocking_issues
                        ],
                        "suggested_repairs": quality_evaluation.suggested_repairs,
                        "evaluator": quality_evaluation.evaluator,
                    },
                    "succeeded" if quality_passed else "failed",
                    None if quality_passed else "Candidate did not pass the hybrid quality gate",
                )
                self._commit_trace(run)
                if quality_passed or attempt >= total_attempts:
                    break
                if deterministic_report["passed"]:
                    if quality_repair_count >= agent_quality_repair_attempts():
                        break
                    quality_repair_count += 1
                repair_context = self._quality_repair_context(
                    authored,
                    testcases,
                    deterministic_report,
                    quality_evaluation,
                    critic_reports,
                    attempt,
                )

            if authored is None or validation_report is None:
                raise last_parse_error or ValueError("AI problem draft JSON does not match the required schema")

            draft = ProblemDraft(
                id=uuid.uuid4(),
                title=authored.title,
                slug=slug,
                description=authored.description,
                difficulty=authored.difficulty,
                tags=dump_json(authored.tags),
                mode=authored.mode,
                input_format=authored.input_format,
                output_format=authored.output_format,
                function_signature=authored.function_signature,
                time_limit=authored.time_limit,
                memory_limit=authored.memory_limit,
                hint=authored.hint,
                official_solution_language=authored.official_solution_language,
                official_solution_code=authored.official_solution_code,
                official_solution_explanation=authored.official_solution_explanation,
                official_solutions_json=dump_json(self._solutions(authored)),
                target_languages_json=dump_json(payload.requested_languages()),
                visualization_json=dump_json(self._visualization(authored)) if authored.visualization else None,
                time_complexity=authored.time_complexity,
                space_complexity=authored.space_complexity,
                testcases_json=dump_json(testcases),
                validation_report_json=dump_json(validation_report),
                source_metadata_json=dump_json({**source_metadata, "agent_session_id": session_id}),
                status="validated" if validation_report["passed"] else "validation_failed",
                created_by=current_user.id,
            )
            self.db.add(draft)
            self.db.flush()
            run.draft_id = draft.id
            run.status = "succeeded"
            run.output_json = dump_json(
                {"draft_id": str(draft.id), "validation": validation_report, "agent_session_id": session_id}
            )
            run.finished_at = utc_now()
            self._add_step(
                run,
                "persistence",
                "sqlalchemy",
                {"draft_status": draft.status},
                {"draft_id": str(draft.id), "status": draft.status},
                "succeeded",
            )
            self.db.commit()
            self.db.refresh(draft)
            self.db.refresh(run)
            return draft, run
        except AIProviderUnavailableError as exc:
            self._fail_run(run, str(exc), "model_call")
            raise AgentRunProviderUnavailableError(str(exc), str(run.id)) from exc
        except (ValidationError, ValueError) as exc:
            self._fail_run(run, str(exc), "validation")
            raise AgentRunFailedError(str(exc), str(run.id)) from exc

    def approve_draft(self, draft_id: str, current_user: User) -> ProblemDraft:
        draft = self._get_draft(draft_id)
        if draft.status == "approved":
            return draft
        if draft.status != "validated":
            raise ValueError("Only validated drafts can be approved")

        draft.slug = self._unique_slug(str(draft.slug), exclude_draft_id=str(draft.id))
        problem = Problem(
            id=uuid.uuid4(),
            title=draft.title,
            slug=draft.slug,
            description=draft.description,
            difficulty=Difficulty(draft.difficulty),
            time_limit=draft.time_limit,
            memory_limit=draft.memory_limit,
            tags=load_json(draft.tags, []),
            hint=draft.hint,
            mode=draft.mode,
            input_format=draft.input_format,
            output_format=draft.output_format,
            function_signature=draft.function_signature,
            visualization_json=draft.visualization_json,
            source="agent",
            is_public=True,
            created_by=current_user.id,
        )
        self.db.add(problem)
        self.db.flush()

        testcases = load_json(draft.testcases_json, [])
        for index, testcase in enumerate(testcases, start=1):
            self.db.add(
                TestCase(
                    id=uuid.uuid4(),
                    problem_id=problem.id,
                    input=testcase["input"],
                    output=testcase["output"],
                    io_metadata_json=dump_json(testcase.get("io_metadata")) if testcase.get("io_metadata") else None,
                    is_hidden=bool(testcase["is_hidden"]),
                    is_sample=bool(testcase["is_sample"]),
                    score=10,
                    order=index,
                )
            )

        for solution in self._solutions_from_record(draft):
            self.db.add(
                Solution(
                    id=uuid.uuid4(),
                    problem_id=problem.id,
                    language=solution["language"],
                    code=solution["code"],
                    explanation=solution["explanation"],
                    time_complexity=draft.time_complexity,
                    space_complexity=draft.space_complexity,
                    is_official=True,
                    created_by=current_user.id,
                )
            )
        draft.status = "approved"
        draft.approved_problem_id = problem.id
        self._add_approval_step(draft, current_user, "approved", {"problem_id": str(problem.id)})
        self.db.commit()
        self.db.refresh(draft)
        return draft

    def reject_draft(self, draft_id: str, current_user: User) -> ProblemDraft:
        draft = self._get_draft(draft_id)
        if draft.status == "approved":
            raise ValueError("Approved drafts cannot be rejected")
        if draft.status != "rejected":
            draft.status = "rejected"
            self._add_approval_step(draft, current_user, "rejected", {})
            self.db.commit()
            self.db.refresh(draft)
        return draft

    def chat_about_run(
        self,
        run_id: str,
        message: str,
        model_profile: str,
        locale: str,
        current_user: User,
    ) -> tuple[str, list[str], AgentStep]:
        run = self.db.query(AgentRun).filter(AgentRun.id == run_id).first()
        if not run:
            raise LookupError("Agent run not found")
        self._ensure_run_access(run, current_user)
        provider = self.provider
        if provider is None:
            config = resolve_ai_config(model_profile)
            provider = build_provider(config)
        prompt = json.dumps(
            {
                "task": "Explain this LightningArena admin agent run and suggest concrete next actions.",
                "response_language": ai_response_language(locale),
                "admin_message": message.strip(),
                "run": self._safe_run_context(run),
                "required_json_schema": {
                    "message": "short answer for the admin",
                    "suggested_actions": ["short actionable suggestions"],
                },
                "rules": [
                    "Do not reveal hidden testcase content.",
                    "Do not reproduce full raw source material or full code blocks.",
                    "Keep the answer focused on diagnosis, retry guidance, or manual edits.",
                ],
            },
            ensure_ascii=False,
        )
        try:
            completion = provider.complete_json_with_metadata(
                "You are LightningArena's admin-only Agent Run assistant. Return only JSON.",
                prompt,
            )
        except AIProviderEmptyResponseError as exc:
            self._add_step(
                run,
                "agent_chat",
                "ai_provider.complete_json",
                {
                    "model_profile": model_profile,
                    "locale": locale,
                    "message_length": len(message.strip()),
                    "asked_by": str(current_user.id),
                },
                exc.metadata,
                "failed",
                str(exc),
            )
            self.db.commit()
            raise ValueError(str(exc)) from exc
        data = self._extract_json(completion.content)
        answer = str(data.get("message") or completion.content.strip()[:1200] or "No answer was returned.")
        suggested = data.get("suggested_actions")
        if isinstance(suggested, str):
            suggested_actions = [suggested]
        elif isinstance(suggested, list):
            suggested_actions = [str(item) for item in suggested if item is not None][:6]
        else:
            suggested_actions = []
        step = self._add_step(
            run,
            "agent_chat",
            "ai_provider.complete_json",
            {
                "model_profile": model_profile,
                "locale": locale,
                "message_length": len(message.strip()),
                "asked_by": str(current_user.id),
            },
            {
                **completion.metadata,
                "message_length": len(answer),
                "suggested_actions": suggested_actions,
                "suggested_action_count": len(suggested_actions),
            },
            "succeeded",
        )
        self.db.commit()
        return answer, suggested_actions, step

    def retry_run(
        self,
        run_id: str,
        guidance: str | None,
        locale: str | None,
        model_profile: str | None,
        current_user: User,
    ) -> tuple[ProblemDraft, AgentRun]:
        parent = self.db.query(AgentRun).filter(AgentRun.id == run_id).first()
        if not parent:
            raise LookupError("Agent run not found")
        self._ensure_run_access(parent, current_user)
        parent_input = load_json(parent.input_json, {})
        session_id = self._agent_session_id(parent)
        retry_guidance = (guidance or "").strip()
        if parent.run_type == "problem_import":
            payload = ProblemImportRequest.model_validate(parent_input)
            updates: dict[str, Any] = {}
            if locale:
                updates["locale"] = locale
            if model_profile:
                updates["model_profile"] = model_profile
            if retry_guidance:
                notes = "\n\n".join(part for part in [payload.import_notes, f"Retry guidance: {retry_guidance}"] if part)
                updates["import_notes"] = notes[:2000]
            payload = payload.model_copy(update=updates)
            draft, retry = self.create_import_draft(payload, current_user, agent_session_id=session_id)
        elif parent.run_type == "problem_authoring":
            payload = ProblemAuthoringRequest.model_validate(parent_input)
            updates = {}
            if locale:
                updates["locale"] = locale
            if model_profile:
                updates["model_profile"] = model_profile
            if retry_guidance:
                constraints = "\n\n".join(part for part in [payload.constraints, f"Retry guidance: {retry_guidance}"] if part)
                updates["constraints"] = constraints[:2000]
            payload = payload.model_copy(update=updates)
            draft, retry = self.create_draft(payload, current_user, agent_session_id=session_id)
        else:
            raise ValueError("Only problem authoring and import runs can be retried")

        retry_input = load_json(retry.input_json, {})
        retry_input["agent_session_id"] = session_id
        retry_input["parent_run_id"] = str(parent.id)
        if retry_guidance:
            retry_input["retry_guidance"] = retry_guidance[:500]
        retry.input_json = dump_json(retry_input)
        retry_output = load_json(retry.output_json, {})
        retry_output["agent_session_id"] = session_id
        retry_output["parent_run_id"] = str(parent.id)
        retry.output_json = dump_json(retry_output)
        draft_metadata = load_json(draft.source_metadata_json, {})
        draft_metadata["agent_session_id"] = session_id
        draft_metadata["parent_run_id"] = str(parent.id)
        if retry_guidance:
            draft_metadata["retry_guidance"] = retry_guidance[:500]
        draft.source_metadata_json = dump_json(draft_metadata)
        self.db.commit()
        self.db.refresh(draft)
        self.db.refresh(retry)
        return draft, retry

    def update_draft(self, draft_id: str, payload: ProblemDraftUpdate, current_user: User) -> ProblemDraft:
        draft = self._get_draft(draft_id)
        if draft.status == "approved":
            raise ValueError("Approved drafts cannot be edited")
        if draft.status == "rejected":
            raise ValueError("Rejected drafts cannot be edited")

        values = payload.model_dump(exclude_unset=True)
        changed_fields = sorted(values.keys())
        if "title" in values and values["title"] is not None:
            draft.title = str(values["title"]).strip()
        if "slug" in values:
            requested_slug = str(values["slug"] or "").strip()
            if requested_slug:
                normalized_slug = normalize_slug(requested_slug)
                if self._slug_exists(normalized_slug, exclude_draft_id=str(draft.id)):
                    raise ValueError(f"Slug already exists: {normalized_slug}")
                draft.slug = normalized_slug
            else:
                draft.slug = self._unique_slug(str(draft.title), exclude_draft_id=str(draft.id))
        if "description" in values and values["description"] is not None:
            draft.description = str(values["description"]).strip()
        if "difficulty" in values and values["difficulty"] is not None:
            draft.difficulty = values["difficulty"]
        if "tags" in values and values["tags"] is not None:
            draft.tags = dump_json(values["tags"])
        if "mode" in values and values["mode"] is not None:
            draft.mode = values["mode"]
        if "target_languages" in values and values["target_languages"] is not None:
            draft.target_languages_json = dump_json(values["target_languages"])
        if "input_format" in values:
            draft.input_format = self._nullable_text(values["input_format"])
        if "output_format" in values:
            draft.output_format = self._nullable_text(values["output_format"])
        if "function_signature" in values:
            draft.function_signature = self._nullable_text(values["function_signature"])
        if "time_limit" in values and values["time_limit"] is not None:
            draft.time_limit = int(values["time_limit"])
        if "memory_limit" in values and values["memory_limit"] is not None:
            draft.memory_limit = int(values["memory_limit"])
        if "hint" in values:
            draft.hint = self._nullable_text(values["hint"])
        if "official_solution_language" in values and values["official_solution_language"] is not None:
            draft.official_solution_language = str(values["official_solution_language"]).strip() or "python"
        if "official_solution_code" in values and values["official_solution_code"] is not None:
            draft.official_solution_code = str(values["official_solution_code"])
        if "official_solution_explanation" in values and values["official_solution_explanation"] is not None:
            draft.official_solution_explanation = str(values["official_solution_explanation"]).strip()
        if "official_solutions" in values and values["official_solutions"] is not None:
            updated_solutions = self._normalize_updated_solutions(values["official_solutions"])
            if not updated_solutions:
                raise ValueError("At least one official solution is required")
            draft.official_solutions_json = dump_json(updated_solutions)
            primary = self._solutions_from_record(draft)[0]
            draft.official_solution_language = primary["language"]
            draft.official_solution_code = primary["code"]
            draft.official_solution_explanation = primary["explanation"]
        elif any(
            key in values
            for key in (
                "official_solution_language",
                "official_solution_code",
                "official_solution_explanation",
            )
        ):
            draft.official_solutions_json = dump_json(
                self._merge_primary_solution_into_solutions(draft)
            )
        if "visualization" in values:
            draft.visualization_json = dump_json(self._normalize_visualization(values["visualization"])) if values["visualization"] else None
        if "time_complexity" in values:
            draft.time_complexity = self._nullable_text(values["time_complexity"])
        if "space_complexity" in values:
            draft.space_complexity = self._nullable_text(values["space_complexity"])

        testcases = load_json(draft.testcases_json, [])
        if "testcases" in values and values["testcases"] is not None:
            testcases = self._normalize_updated_testcases(values["testcases"])
            draft.testcases_json = dump_json(testcases)

        authored = self._draft_model_from_record(draft, testcases)
        required_languages = self._target_languages_from_record(draft, authored)
        deterministic_report = self.validator.validate(authored, testcases, required_languages)
        validation_report = deterministic_report
        quality_evaluation: AgentQualityEvaluation | None = None
        if self.multi_agent_enabled:
            quality_evaluation = deterministic_quality_evaluation(
                authored,
                deterministic_report,
                threshold=agent_quality_threshold(),
            )
            quality_passed = quality_gate_passes(
                quality_evaluation,
                threshold=agent_quality_threshold(),
            )
            validation_report = {
                **deterministic_report,
                "passed": quality_passed,
                "deterministic_passed": bool(deterministic_report["passed"]),
                "summary": (
                    deterministic_report.get("summary")
                    if quality_passed
                    else "quality_gate_failed"
                ),
                "quality_evaluation": quality_evaluation.model_dump(),
                "critic_reports": [],
                "workflow": {
                    "version": "multi-agent-v1",
                    "roles": ["admin_editor", "deterministic_validator"],
                    "manual_revalidation": True,
                },
            }
        draft.validation_report_json = dump_json(validation_report)
        draft.status = "validated" if validation_report["passed"] else "validation_failed"

        run = AgentRun(
            id=uuid.uuid4(),
            run_type="problem_authoring",
            status="succeeded",
            input_json=dump_json(
                {
                    "draft_id": str(draft.id),
                    "changed_fields": changed_fields,
                    "testcase_count": len(testcases),
                }
            ),
            output_json=dump_json({"draft_id": str(draft.id), "validation": validation_report}),
            model_profile="manual",
            locale=normalize_locale(current_user.locale),
            created_by=current_user.id,
            draft_id=draft.id,
            finished_at=utc_now(),
        )
        self.db.add(run)
        self.db.flush()
        self._add_step(
            run,
            "manual_edit",
            "admin",
            {"draft_id": str(draft.id), "changed_fields": changed_fields, "testcase_count": len(testcases)},
            {**self._validation_step_output(validation_report), "draft_status": draft.status},
            "succeeded" if validation_report["passed"] else "failed",
            None if validation_report["passed"] else "Draft validation failed",
        )
        if quality_evaluation is not None:
            self._add_step(
                run,
                "quality_gate",
                "deterministic_manual_quality_gate",
                {
                    "threshold": agent_quality_threshold(),
                    "deterministic_passed": bool(deterministic_report["passed"]),
                },
                {
                    "passed": bool(validation_report["passed"]),
                    "score": quality_evaluation.overall_score,
                    "decision": quality_evaluation.decision,
                    "dimensions": quality_evaluation.dimensions,
                    "blocking_issues": [
                        issue.model_dump()
                        for issue in quality_evaluation.blocking_issues
                    ],
                    "suggested_repairs": quality_evaluation.suggested_repairs,
                    "evaluator": "deterministic-manual",
                },
                "succeeded" if validation_report["passed"] else "failed",
                None
                if validation_report["passed"]
                else "Manual changes did not pass the deterministic quality gate",
            )
        self.db.commit()
        self.db.refresh(draft)
        return draft

    def revalidate_draft(self, draft_id: str, current_user: User) -> ProblemDraft:
        return self.update_draft(draft_id, ProblemDraftUpdate(), current_user)

    def generate_solution_for_draft(
        self,
        draft_id: str,
        language: str,
        model_profile: str,
        locale: str,
        current_user: User,
        draft_update: ProblemDraftUpdate | None = None,
    ) -> AuthoredOfficialSolution:
        draft = self._get_draft(draft_id)
        if draft.status in {"approved", "rejected"}:
            raise ValueError("Approved or rejected drafts are read-only")
        language = language.strip().lower()
        if not Language.is_supported(language):
            raise ValueError(f"Unsupported language: {language}")

        run = AgentRun(
            id=uuid.uuid4(),
            run_type="problem_authoring_solution",
            status="running",
            input_json=dump_json({"draft_id": str(draft.id), "language": language}),
            output_json="{}",
            model_profile=model_profile,
            locale=locale,
            created_by=current_user.id,
            draft_id=draft.id,
        )
        self.db.add(run)
        self.db.flush()

        try:
            context = self._solution_generation_context(draft, language, locale, draft_update)
            provider = self.provider
            if provider is None:
                config = resolve_ai_config(model_profile)
                provider = build_provider(config)
            completion = provider.complete_json_with_metadata(
                problem_authoring.SOLUTION_SYSTEM_PROMPT,
                problem_authoring.build_solution_prompt(context),
            )
            raw = completion.content
            self._add_step(
                run,
                "solution_generation",
                "ai_provider.complete_json",
                {"draft_id": str(draft.id), "language": language, "model_profile": model_profile},
                {**completion.metadata, "raw_length": len(raw)},
                "succeeded",
            )
            solution = self._parse_solution_response(raw, language)
            run.status = "succeeded"
            run.output_json = dump_json({"language": solution.language, "code_length": len(solution.code)})
            run.finished_at = utc_now()
            self.db.commit()
            return solution
        except AIProviderUnavailableError as exc:
            self._fail_run(run, str(exc), "solution_generation")
            raise AgentRunProviderUnavailableError(str(exc), str(run.id)) from exc
        except AIProviderEmptyResponseError as exc:
            self._fail_run(run, str(exc), "solution_generation")
            raise AgentRunFailedError(str(exc), str(run.id)) from exc
        except (ValidationError, ValueError) as exc:
            self._fail_run(run, str(exc), "solution_generation")
            raise AgentRunFailedError(str(exc), str(run.id)) from exc

    def generate_solution_from_context(
        self,
        context: dict[str, Any],
        language: str,
        model_profile: str,
    ) -> AuthoredOfficialSolution:
        """Generate one official solution from a sanitized admin context."""
        language = language.strip().lower()
        if not Language.is_supported(language):
            raise ValueError(f"Unsupported language: {language}")
        provider = self.provider
        if provider is None:
            config = resolve_ai_config(model_profile)
            provider = build_provider(config)
        try:
            raw = provider.complete_json(
                problem_authoring.SOLUTION_SYSTEM_PROMPT,
                problem_authoring.build_solution_prompt(context),
            )
        except AIProviderEmptyResponseError as exc:
            raise ValueError(str(exc)) from exc
        return self._parse_solution_response(raw, language)

    def _call_model(
        self,
        payload: ProblemAuthoringRequest | ProblemImportRequest,
        repair_context: dict[str, Any] | None,
        system_prompt: str,
        prompt_builder: Callable[[dict[str, Any]], str],
    ) -> str:
        return self._call_model_completion(payload, repair_context, system_prompt, prompt_builder).content

    def _call_model_completion(
        self,
        payload: ProblemAuthoringRequest | ProblemImportRequest,
        repair_context: dict[str, Any] | None,
        system_prompt: str,
        prompt_builder: Callable[[dict[str, Any]], str],
    ) -> AICompletion:
        provider = self.provider
        if provider is None:
            config = resolve_ai_config(payload.model_profile)
            provider = build_provider(config)
        context = payload.model_dump()
        context["response_language"] = ai_response_language(payload.locale)
        if repair_context:
            context["repair_request"] = repair_context
        return provider.complete_json_with_metadata(system_prompt, prompt_builder(context))

    def _role_completion(
        self,
        payload: ProblemAuthoringRequest | ProblemImportRequest,
        system_prompt: str,
        user_prompt: str,
        *,
        profile_override: str | None = None,
    ) -> AICompletion:
        provider = self.provider
        if provider is None:
            provider = build_provider(resolve_ai_config(profile_override or payload.model_profile))
        return provider.complete_json_with_metadata(system_prompt, user_prompt)

    def _run_requirements_planner(
        self,
        payload: ProblemAuthoringRequest | ProblemImportRequest,
        run: AgentRun,
    ) -> dict[str, Any]:
        context = payload.model_dump()
        context["response_language"] = ai_response_language(payload.locale)
        if isinstance(payload, ProblemImportRequest):
            context["raw_material_length"] = len(payload.raw_material)
        try:
            completion = self._role_completion(
                payload,
                multi_agent.PLANNER_SYSTEM_PROMPT,
                multi_agent.build_planner_prompt(context),
            )
        except AIProviderEmptyResponseError as exc:
            completion = AICompletion(content="", metadata=exc.metadata)
        plan = extract_json_object(completion.content)
        if not plan:
            plan = {
                "summary": "Use the authoring request as the execution contract.",
                "algorithm_family": "infer from topic",
                "contract_risks": [],
                "boundary_categories": ["minimum input", "maximum input", "degenerate input"],
                "solution_invariants": [],
                "visualization_strategy": "show the official solution invariant step by step",
                "author_instructions": ["Return the complete LightningArena draft JSON contract."],
            }
        self._add_step(
            run,
            "planning",
            "requirements_planner",
            {
                "model_profile": payload.model_profile,
                "topic": getattr(payload, "topic", None),
                "mode": payload.mode,
                "target_languages": payload.requested_languages(),
                "raw_material_length": len(payload.raw_material)
                if isinstance(payload, ProblemImportRequest)
                else None,
            },
            {
                **completion.metadata,
                "plan": plan,
                "raw_length": len(completion.content),
                "fallback_used": not bool(extract_json_object(completion.content)),
            },
            "succeeded" if extract_json_object(completion.content) else "failed",
            None if extract_json_object(completion.content) else "Planner returned invalid JSON; safe fallback plan used",
        )
        self._commit_trace(run)
        return plan

    def _evaluate_candidate_quality(
        self,
        payload: ProblemAuthoringRequest | ProblemImportRequest,
        run: AgentRun,
        authored: AuthoredProblemDraft,
        validation_report: dict[str, Any],
        attempt: int,
    ) -> tuple[AgentQualityEvaluation, list[AgentCriticReport]]:
        deterministic = deterministic_quality_evaluation(
            authored,
            validation_report,
            threshold=agent_quality_threshold(),
        )
        if not self.multi_agent_enabled:
            deterministic.overall_score = 100 if validation_report.get("passed") else 0
            deterministic.dimensions = {
                name: deterministic.overall_score for name in deterministic.dimensions
            }
            deterministic.decision = "pass" if validation_report.get("passed") else "repair"
            deterministic.blocking_issues = [
                issue
                for issue in deterministic.blocking_issues
                if issue.severity == "blocking"
            ]
            deterministic.suggested_repairs = [
                issue.message for issue in deterministic.blocking_issues
            ]
            return deterministic, []
        if not validation_report.get("passed"):
            return deterministic, []

        candidate = sanitized_candidate_context(authored, validation_report)
        critics: list[AgentCriticReport] = []
        critic_specs = (
            (
                "test_design_review",
                "test_designer",
                multi_agent.TESTCASE_CRITIC_SYSTEM_PROMPT,
                multi_agent.build_testcase_critic_prompt,
            ),
            (
                "solution_review",
                "solution_critic",
                multi_agent.SOLUTION_CRITIC_SYSTEM_PROMPT,
                multi_agent.build_solution_critic_prompt,
            ),
        )
        critic_prompt_context = {
            **candidate,
            "attempt": attempt,
            "response_language": ai_response_language(payload.locale),
        }

        def invoke_critic(spec) -> AICompletion:
            _step_type, _role, system_prompt, prompt_builder = spec
            try:
                return self._role_completion(
                    payload,
                    system_prompt,
                    prompt_builder(critic_prompt_context),
                    profile_override=self._evaluator_profile(),
                )
            except AIProviderEmptyResponseError as exc:
                return AICompletion(content="", metadata=exc.metadata)

        if self.provider is None:
            with ThreadPoolExecutor(max_workers=2, thread_name_prefix="lightningarena-agent-critic") as executor:
                completions = list(executor.map(invoke_critic, critic_specs))
        else:
            completions = [invoke_critic(spec) for spec in critic_specs]

        for (step_type, role, _system_prompt, _prompt_builder), completion in zip(
            critic_specs,
            completions,
            strict=True,
        ):
            valid_json = bool(extract_json_object(completion.content))
            try:
                critic = parse_critic_report(completion.content, role)
            except (TypeError, ValueError):
                valid_json = False
                critic = AgentCriticReport(
                    role=role,
                    score=50,
                    confidence=0,
                )
            critics.append(critic)
            self._add_step(
                run,
                step_type,
                role,
                {
                    "attempt": attempt,
                    "deterministic_passed": bool(validation_report.get("passed")),
                    "public_sample_count": validation_report.get("public_sample_count"),
                    "hidden_testcase_count": validation_report.get("hidden_testcase_count"),
                    "parallel_group": "candidate_critics",
                },
                {
                    **completion.metadata,
                    "score": critic.score,
                    "confidence": critic.confidence,
                    "issues": [issue.model_dump() for issue in critic.issues],
                    "missing_boundary_categories": critic.missing_boundary_categories,
                    "suggested_repairs": critic.suggested_repairs,
                    "raw_length": len(completion.content),
                    "fallback_used": not valid_json,
                },
                "succeeded" if valid_json else "failed",
                None if valid_json else f"{role} returned invalid JSON; neutral fallback report used",
            )
            self._commit_trace(run)

        evaluator_context = {
            "attempt": attempt,
            "threshold": agent_quality_threshold(),
            "deterministic_evaluation": deterministic.model_dump(),
            "critic_reports": [report.model_dump() for report in critics],
            "candidate": candidate,
            "response_language": ai_response_language(payload.locale),
        }
        try:
            completion = self._role_completion(
                payload,
                multi_agent.EVALUATOR_SYSTEM_PROMPT,
                multi_agent.build_evaluator_prompt(evaluator_context),
                profile_override=self._evaluator_profile(),
            )
        except AIProviderEmptyResponseError as exc:
            completion = AICompletion(content="", metadata=exc.metadata)
        valid_json = bool(extract_json_object(completion.content))
        evaluation = (
            parse_hybrid_evaluation(
                completion.content,
                deterministic,
                critics,
                threshold=agent_quality_threshold(),
            )
            if valid_json
            else deterministic.model_copy(update={"evaluator": "deterministic-fallback"})
        )
        self._add_step(
            run,
            "evaluation",
            "quality_evaluator",
            {
                "attempt": attempt,
                "threshold": agent_quality_threshold(),
                "deterministic_passed": deterministic.deterministic_passed,
                "critic_scores": {report.role: report.score for report in critics},
            },
            {
                **completion.metadata,
                **evaluation.model_dump(),
                "raw_length": len(completion.content),
                "fallback_used": not valid_json,
            },
            "succeeded" if valid_json else "failed",
            None if valid_json else "Evaluator returned invalid JSON; deterministic fallback used",
        )
        self._commit_trace(run)
        return evaluation, critics

    def _evaluator_profile(self) -> str | None:
        profile = str(getattr(settings, "AI_AGENT_EVALUATOR_PROFILE", "") or "").strip()
        return profile or None

    def _quality_repair_context(
        self,
        authored: AuthoredProblemDraft,
        testcases: list[dict[str, Any]],
        deterministic_report: dict[str, Any],
        evaluation: AgentQualityEvaluation,
        critics: list[AgentCriticReport],
        attempt: int,
    ) -> dict[str, Any]:
        context = self._validation_repair_context(
            authored,
            testcases,
            deterministic_report,
            attempt,
        )
        context.update(
            {
                "kind": "multi_agent_quality_repair",
                "instruction": (
                    "Return a complete replacement JSON object that fixes the cited quality issues. "
                    "Do not merely claim the issues are fixed. Hidden testcase values remain omitted."
                ),
                "quality_evaluation": {
                    "score": evaluation.overall_score,
                    "decision": evaluation.decision,
                    "dimensions": evaluation.dimensions,
                    "issues": [issue.model_dump() for issue in evaluation.blocking_issues],
                    "suggested_repairs": evaluation.suggested_repairs,
                },
                "critic_reports": [
                    {
                        "role": report.role,
                        "score": report.score,
                        "issues": [issue.model_dump() for issue in report.issues],
                        "missing_boundary_categories": report.missing_boundary_categories,
                        "suggested_repairs": report.suggested_repairs,
                    }
                    for report in critics
                ],
            }
        )
        return context

    def _agent_session_id(self, run: AgentRun, seen: set[str] | None = None) -> str:
        seen = seen or set()
        run_id = str(run.id)
        if run_id in seen:
            return run_id
        seen.add(run_id)

        run_input = load_json(run.input_json, {})
        run_output = load_json(run.output_json, {})
        for source in (run_input, run_output):
            session_id = str(source.get("agent_session_id") or "").strip()
            if session_id:
                return session_id

        parent_run_id = str(run_input.get("parent_run_id") or run_output.get("parent_run_id") or "").strip()
        if parent_run_id:
            parent = self.db.query(AgentRun).filter(AgentRun.id == parent_run_id).first()
            if parent is not None:
                return self._agent_session_id(parent, seen)

        raw_material = str(run_input.get("raw_material") or "").strip()
        if raw_material:
            digest = hashlib.sha256(raw_material.encode("utf-8")).hexdigest()[:16]
            return f"legacy-import:{run.created_by}:{run_input.get('mode') or 'unknown'}:{digest}"
        topic = str(run_input.get("topic") or "").strip()
        if topic:
            digest = hashlib.sha256(topic.encode("utf-8")).hexdigest()[:16]
            return f"legacy-topic:{run.created_by}:{run.run_type}:{run_input.get('mode') or 'unknown'}:{digest}"
        return run_id

    def _prepare_authored_draft(
        self,
        authored: AuthoredProblemDraft,
        payload: ProblemAuthoringRequest | ProblemImportRequest,
    ) -> AuthoredProblemDraft:
        requested = payload.requested_languages()
        solutions = self._ordered_solutions_for_languages(authored.official_solutions, requested)
        primary = solutions[0] if solutions else AuthoredOfficialSolution(
            language=payload.target_language,
            code=authored.official_solution_code,
            explanation=authored.official_solution_explanation,
        )
        prepared = authored.model_copy(
            update={
                "difficulty": payload.difficulty,
                "mode": payload.mode,
                "tags": self._import_tags(payload.tags, authored.tags) if isinstance(payload, ProblemImportRequest) else payload.tags or authored.tags,
                "official_solution_language": primary.language,
                "official_solution_code": primary.code,
                "official_solution_explanation": primary.explanation,
                "official_solutions": solutions,
            }
        )
        return self._with_auto_io_metadata(prepared)

    def _with_auto_io_metadata(self, authored: AuthoredProblemDraft) -> AuthoredProblemDraft:
        if authored.mode not in {"function", "both"} or not str(authored.function_signature or "").strip():
            return authored
        try:
            parameter_names = self._authored_function_parameters(authored)
        except ValueError:
            return authored

        public_cases, public_complete = self._cases_with_auto_io_metadata(
            authored.public_sample_testcases,
            authored,
            parameter_names,
        )
        hidden_cases, hidden_complete = self._cases_with_auto_io_metadata(
            authored.hidden_testcases,
            authored,
            parameter_names,
        )
        next_mode = "both" if public_complete and hidden_complete else authored.mode
        return authored.model_copy(
            update={
                "mode": next_mode,
                "public_sample_testcases": public_cases,
                "hidden_testcases": hidden_cases,
            }
        )

    def _authored_function_parameters(self, authored: AuthoredProblemDraft) -> list[str]:
        signature = str(authored.function_signature or "")
        match = re.search(r"def\s+[A-Za-z_][A-Za-z0-9_]*\s*\((?P<params>.*?)\)", signature, re.DOTALL)
        if not match:
            raise ValueError("Function mode requires a parseable Python function signature")
        names: list[str] = []
        for item in self._split_function_parameters(match.group("params")):
            cleaned = item.strip()
            if not cleaned or cleaned in {"self", "cls"} or cleaned.startswith("*"):
                continue
            name = cleaned.split(":", 1)[0].split("=", 1)[0].strip()
            if name and re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", name):
                names.append(name)
        if not names:
            raise ValueError("Function mode requires at least one function parameter")
        return names

    def _split_function_parameters(self, params: str) -> list[str]:
        parts: list[str] = []
        start = 0
        depth = 0
        for index, char in enumerate(params):
            if char in "([{":
                depth += 1
            elif char in ")]}" and depth:
                depth -= 1
            elif char == "," and depth == 0:
                parts.append(params[start:index])
                start = index + 1
        parts.append(params[start:])
        return parts

    def _cases_with_auto_io_metadata(
        self,
        cases: list[AuthoredTestCase],
        authored: AuthoredProblemDraft,
        parameter_names: list[str],
    ) -> tuple[list[AuthoredTestCase], bool]:
        completed = True
        enriched: list[AuthoredTestCase] = []
        for testcase in cases:
            next_case = self._case_with_auto_io_metadata(testcase, authored, parameter_names)
            if not next_case.io_metadata or "acm" not in next_case.io_metadata or "function" not in next_case.io_metadata:
                completed = False
            enriched.append(next_case)
        return enriched, completed

    def _case_with_auto_io_metadata(
        self,
        testcase: AuthoredTestCase,
        authored: AuthoredProblemDraft,
        parameter_names: list[str],
    ) -> AuthoredTestCase:
        metadata = dict(testcase.io_metadata or {})
        acm_view = metadata.get("acm") if isinstance(metadata.get("acm"), dict) else {}
        function_view = metadata.get("function") if isinstance(metadata.get("function"), dict) else {}
        if (
            acm_view.get("input") is not None
            and acm_view.get("output") is not None
            and function_view.get("input") is not None
            and function_view.get("output") is not None
        ):
            return testcase

        function_input = str(function_view.get("input") if function_view.get("input") is not None else testcase.input)
        function_output = str(function_view.get("output") if function_view.get("output") is not None else testcase.output)
        try:
            args = normalize_function_call_args(function_input, parameter_names)
            acm_view = build_acm_view(
                authored.slug_candidate or "generated-problem",
                str(authored.function_signature or ""),
                args,
                function_output,
            )
        except ValueError:
            return testcase

        metadata["function"] = {"input": function_input, "output": function_output}
        metadata["acm"] = acm_view
        return testcase.model_copy(update={"io_metadata": metadata})

    def _import_tags(self, requested_tags: list[str], authored_tags: list[str]) -> list[str]:
        merged: list[str] = []
        for tag in [*requested_tags, *authored_tags]:
            cleaned = str(tag or "").strip()
            if cleaned and cleaned not in merged:
                merged.append(cleaned)
        return merged[:10]

    def _parse_model_response(self, raw: str) -> AuthoredProblemDraft:
        data = self._extract_json(raw)
        candidate = self._find_draft_payload(data)
        try:
            return AuthoredProblemDraft.model_validate(candidate)
        except ValidationError as exc:
            missing = [
                ".".join(str(part) for part in error["loc"])
                for error in exc.errors()
                if error.get("type") == "missing"
            ]
            if missing:
                preview = ", ".join(missing[:8])
                suffix = "..." if len(missing) > 8 else ""
                raise ValueError(f"AI problem draft JSON is missing required fields: {preview}{suffix}") from exc
            raise ValueError(
                "AI problem draft JSON does not match the required schema: "
                f"{self._validation_error_summary(exc)}"
            ) from exc

    def _parse_solution_response(self, raw: str, language: str) -> AuthoredOfficialSolution:
        data = self._extract_json(raw)
        candidate = self._find_solution_payload(data)
        if str(candidate.get("language") or "").strip().lower() != language:
            candidate = {**candidate, "language": language}
        try:
            return AuthoredOfficialSolution.model_validate(candidate)
        except ValidationError as exc:
            raise ValueError(
                "AI official solution JSON does not match the required schema: "
                f"{self._validation_error_summary(exc)}"
            ) from exc

    def _find_solution_payload(self, data: Any) -> dict[str, Any]:
        if isinstance(data, str):
            return self._find_solution_payload(self._extract_json(data))
        if not isinstance(data, dict):
            raise ValueError("AI provider did not return a JSON object for the official solution")
        if {"language", "code", "explanation"} & set(data):
            return data
        for key in ("solution", "official_solution", "data", "result", "output", "content", "json"):
            nested = data.get(key)
            if isinstance(nested, dict | str):
                try:
                    return self._find_solution_payload(nested)
                except ValueError:
                    continue
        keys = ", ".join(sorted(str(key) for key in data.keys())[:8]) or "none"
        raise ValueError(f"AI provider returned JSON without an official solution object. Top-level keys: {keys}")

    def _validation_error_summary(self, exc: ValidationError) -> str:
        summaries = []
        for error in exc.errors():
            loc = ".".join(str(part) for part in error.get("loc", ())) or "root"
            error_type = str(error.get("type") or "invalid")
            summaries.append(f"{loc} ({error_type})")
        if not summaries:
            return "unknown validation error"
        preview = ", ".join(summaries[:8])
        return f"{preview}{'...' if len(summaries) > 8 else ''}"

    def _extract_json(self, raw: str) -> Any:
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            candidate = self._first_balanced_json(raw)
            if candidate:
                try:
                    return json.loads(candidate)
                except json.JSONDecodeError:
                    return {}
        return {}

    def _first_balanced_json(self, raw: str) -> str | None:
        max_depth = 256
        start = -1
        expected_stack: list[str] = []
        in_string = False
        escaped = False
        previous_nonspace = ""
        for index, char in enumerate(raw):
            if start == -1:
                if char == "{":
                    start = index
                    expected_stack = ["}"]
                    previous_nonspace = char
                elif char == "[":
                    start = index
                    expected_stack = ["]"]
                    previous_nonspace = char
                continue

            if in_string:
                if escaped:
                    escaped = False
                elif char == "\\":
                    escaped = True
                elif char == '"':
                    in_string = False
                    previous_nonspace = char
                continue

            if char == '"':
                in_string = True
            elif char == "{":
                expected_stack.append("}")
            elif char == "[":
                expected_stack.append("]")
            if len(expected_stack) > max_depth:
                start = -1
                expected_stack = []
                in_string = False
                escaped = False
                previous_nonspace = ""
                continue
            if char.isalpha() and previous_nonspace not in (":", "[", ","):
                start = -1
                expected_stack = []
                in_string = False
                escaped = False
                previous_nonspace = ""
                continue
            if start == -1:
                continue
            if char in ("{", "["):
                previous_nonspace = char
                continue
            if char in ("}", "]"):
                if not expected_stack or char != expected_stack[-1]:
                    start = -1
                    expected_stack = []
                    in_string = False
                    escaped = False
                    previous_nonspace = ""
                    continue
                expected_stack.pop()
                if not expected_stack:
                    return raw[start : index + 1]
            if not char.isspace():
                previous_nonspace = char
        return None

    def _find_draft_payload(self, data: Any) -> dict[str, Any]:
        if isinstance(data, str):
            return self._find_draft_payload(self._extract_json(data))
        if not isinstance(data, dict):
            raise ValueError("AI provider did not return a JSON object for the problem draft")

        required_signal = {"title", "description", "official_solution_code", "official_solutions"}
        if required_signal & set(data):
            return data

        for key in ("problem", "problem_draft", "draft", "data", "result", "output", "content", "json"):
            nested = data.get(key)
            if isinstance(nested, dict | str):
                try:
                    return self._find_draft_payload(nested)
                except ValueError:
                    continue

        keys = ", ".join(sorted(str(key) for key in data.keys())[:8]) or "none"
        raise ValueError(f"AI provider returned JSON without a problem draft object. Top-level keys: {keys}")

    def _solutions(self, authored: AuthoredProblemDraft) -> list[dict[str, str]]:
        solutions: list[dict[str, str]] = []
        for solution in authored.official_solutions:
            item = {
                "language": solution.language,
                "code": solution.code,
                "explanation": solution.explanation,
            }
            if solution.acm_code:
                item["acm_code"] = solution.acm_code
            if solution.function_code:
                item["function_code"] = solution.function_code
            solutions.append(item)
        return solutions

    def _visualization(self, authored: AuthoredProblemDraft) -> dict[str, Any] | None:
        if not authored.visualization:
            return None
        return authored.visualization.model_dump()

    def _normalize_visualization(self, value: Any) -> dict[str, Any]:
        if isinstance(value, AuthoredVisualization):
            return value.model_dump()
        return AuthoredVisualization.model_validate(value).model_dump()

    def _effective_structured_import_languages(
        self,
        authored: AuthoredProblemDraft,
        requested_languages: list[str],
    ) -> tuple[AuthoredProblemDraft, list[str], list[str]]:
        available_languages: list[str] = []
        for solution in authored.official_solutions:
            language = solution.language.strip().lower()
            if language and language not in available_languages:
                available_languages.append(language)

        requested = [language for language in requested_languages if Language.is_supported(language)]
        effective = [language for language in requested if language in available_languages]
        if not effective and available_languages:
            effective = [available_languages[0]]

        missing = [language for language in requested if language not in available_languages]
        warnings: list[str] = []
        if missing and effective:
            warnings.append(
                "已选择 "
                + ", ".join(missing)
                + "，但本次结构化导入未能可靠补齐这些语言；已保留 "
                + ", ".join(effective)
                + " 以保证草稿通过验证。"
            )

        return self._with_primary_solution(authored, effective or requested), effective or requested, warnings

    def _with_primary_solution(
        self,
        authored: AuthoredProblemDraft,
        preferred_languages: list[str],
    ) -> AuthoredProblemDraft:
        solutions = self._ordered_solutions_for_languages(authored.official_solutions, preferred_languages)
        if not solutions:
            return authored
        primary = solutions[0]
        return authored.model_copy(
            update={
                "official_solution_language": primary.language,
                "official_solution_code": primary.code,
                "official_solution_explanation": primary.explanation,
                "official_solutions": solutions,
            }
        )

    def _ordered_solutions_for_languages(
        self,
        solutions: list[AuthoredOfficialSolution],
        requested_languages: list[str],
    ) -> list[AuthoredOfficialSolution]:
        by_language = {solution.language: solution for solution in solutions}
        ordered: list[AuthoredOfficialSolution] = []
        for language in requested_languages:
            solution = by_language.get(language)
            if solution:
                ordered.append(solution)
        for solution in solutions:
            if solution.language not in {item.language for item in ordered}:
                ordered.append(solution)
        return ordered

    def _testcases(self, authored: AuthoredProblemDraft) -> list[dict[str, Any]]:
        testcases: list[dict[str, Any]] = []
        for index, testcase in enumerate(authored.public_sample_testcases, start=1):
            testcases.append(
                {
                    "input": testcase.input,
                    "output": testcase.output,
                    "io_metadata": testcase.io_metadata,
                    "is_hidden": False,
                    "is_sample": True,
                    "explanation": testcase.explanation,
                    "order": index,
                }
            )
        offset = len(testcases)
        for index, testcase in enumerate(authored.hidden_testcases, start=1):
            testcases.append(
                {
                    "input": testcase.input,
                    "output": testcase.output,
                    "io_metadata": testcase.io_metadata,
                    "is_hidden": True,
                    "is_sample": False,
                    "explanation": testcase.explanation,
                    "order": offset + index,
                }
            )
        return testcases

    def _solution_generation_context(
        self,
        draft: ProblemDraft,
        language: str,
        locale: str,
        draft_update: ProblemDraftUpdate | None,
    ) -> dict[str, Any]:
        values = draft_update.model_dump(exclude_unset=True) if draft_update else {}
        testcases = load_json(draft.testcases_json, [])
        if "testcases" in values and values["testcases"] is not None:
            testcases = self._normalize_updated_testcases(values["testcases"])

        solutions = self._solutions_from_record(draft)
        if "official_solutions" in values and values["official_solutions"] is not None:
            updated_solutions = self._normalize_updated_solutions(values["official_solutions"])
            if updated_solutions:
                solutions = updated_solutions

        hidden_values = [
            str(value)
            for testcase in testcases
            if testcase.get("is_hidden")
            for value in (testcase.get("input"), testcase.get("output"))
            if value is not None and str(value).strip()
        ]

        def redact(value: Any) -> str | None:
            if value is None:
                return None
            text = str(value)
            for secret in hidden_values:
                text = text.replace(secret, "[hidden]")
            return self._truncate_for_prompt(text)

        public_samples = [
            {
                "case_index": index,
                "input": testcase.get("input"),
                "expected_output": testcase.get("output"),
                "explanation": testcase.get("explanation"),
            }
            for index, testcase in enumerate(testcases, start=1)
            if not testcase.get("is_hidden")
        ]

        return {
            "target_language": language,
            "response_language": ai_response_language(locale),
            "title": redact(values.get("title", draft.title)),
            "slug": redact(values.get("slug", draft.slug)),
            "description": redact(values.get("description", draft.description)),
            "difficulty": values.get("difficulty", draft.difficulty),
            "tags": values.get("tags", load_json(draft.tags, [])),
            "mode": values.get("mode", draft.mode),
            "input_format": redact(values.get("input_format", draft.input_format)),
            "output_format": redact(values.get("output_format", draft.output_format)),
            "function_signature": redact(values.get("function_signature", draft.function_signature)),
            "time_limit": values.get("time_limit", draft.time_limit),
            "memory_limit": values.get("memory_limit", draft.memory_limit),
            "hint": redact(values.get("hint", draft.hint)),
            "time_complexity": redact(values.get("time_complexity", draft.time_complexity)),
            "space_complexity": redact(values.get("space_complexity", draft.space_complexity)),
            "public_sample_testcases": public_samples,
            "hidden_testcase_count": sum(1 for testcase in testcases if testcase.get("is_hidden")),
            "existing_official_solutions": [
                {
                    "language": solution["language"],
                    "code": redact(solution.get("code")) or "",
                    "explanation": redact(solution.get("explanation")) or "",
                }
                for solution in solutions
                if solution.get("language") != language
            ],
        }

    def _truncate_for_prompt(self, value: str, limit: int = 6000) -> str:
        if len(value) <= limit:
            return value
        return f"{value[:limit]}...[truncated]"

    def _draft_model_from_record(self, draft: ProblemDraft, testcases: list[dict[str, Any]]) -> AuthoredProblemDraft:
        public_cases: list[AuthoredTestCase] = []
        hidden_cases: list[AuthoredTestCase] = []
        for testcase in testcases:
            case = AuthoredTestCase(
                input=str(testcase.get("input") or ""),
                output=str(testcase.get("output") or ""),
                explanation=self._nullable_text(testcase.get("explanation")),
                io_metadata=testcase.get("io_metadata") if isinstance(testcase.get("io_metadata"), dict) else None,
            )
            if testcase.get("is_hidden"):
                hidden_cases.append(case)
            else:
                public_cases.append(case)
        solutions = self._solutions_from_record(draft)
        if not solutions:
            raise ValueError("At least one official solution is required")
        primary = solutions[0]
        return AuthoredProblemDraft(
            title=str(draft.title),
            slug_candidate=str(draft.slug),
            description=str(draft.description),
            input_format=draft.input_format,
            output_format=draft.output_format,
            function_signature=draft.function_signature,
            difficulty=str(draft.difficulty),
            tags=load_json(draft.tags, []),
            mode=str(draft.mode),
            time_limit=int(draft.time_limit or 1000),
            memory_limit=int(draft.memory_limit or 256),
            hint=draft.hint,
            official_solution_language=primary["language"],
            official_solution_code=primary["code"],
            official_solution_explanation=primary["explanation"],
            official_solutions=[
                AuthoredOfficialSolution(
                    language=solution["language"],
                    code=solution["code"],
                    explanation=solution["explanation"],
                    acm_code=solution.get("acm_code"),
                    function_code=solution.get("function_code"),
                )
                for solution in solutions
            ],
            visualization=self._visualization_from_record(draft),
            time_complexity=str(draft.time_complexity or ""),
            space_complexity=str(draft.space_complexity or ""),
            public_sample_testcases=public_cases,
            hidden_testcases=hidden_cases,
        )

    def _visualization_from_record(self, draft: ProblemDraft) -> AuthoredVisualization | None:
        raw = load_json(getattr(draft, "visualization_json", None), None)
        if not isinstance(raw, dict):
            return None
        try:
            return AuthoredVisualization.model_validate(raw)
        except ValidationError:
            return None

    def _solutions_from_record(self, draft: ProblemDraft) -> list[dict[str, str]]:
        raw_solutions = load_json(getattr(draft, "official_solutions_json", None), [])
        normalized = self._normalize_updated_solutions(raw_solutions)
        if normalized:
            return normalized
        code = normalize_source_code(str(draft.official_solution_code or ""))
        explanation = str(draft.official_solution_explanation or "")
        if code.strip() and explanation.strip():
            return [
                {
                    "language": str(draft.official_solution_language or "python"),
                    "code": code,
                    "explanation": explanation,
                }
            ]
        return []

    def _target_languages_from_record(
        self,
        draft: ProblemDraft,
        authored: AuthoredProblemDraft | None = None,
    ) -> list[str]:
        raw_languages = load_json(getattr(draft, "target_languages_json", None), [])
        languages: list[str] = []
        if isinstance(raw_languages, list):
            for item in raw_languages:
                language = str(item or "").strip().lower()
                if language and Language.is_supported(language) and language not in languages:
                    languages.append(language)
        if languages:
            return languages
        source = authored.official_solutions if authored else []
        for solution in source:
            language = solution.language
            if language not in languages:
                languages.append(language)
        if not languages:
            for solution in self._solutions_from_record(draft):
                language = solution["language"]
                if language not in languages:
                    languages.append(language)
        return languages

    def _normalize_updated_solutions(self, raw_solutions: list[Any]) -> list[dict[str, str]]:
        normalized: list[dict[str, str]] = []
        seen: set[str] = set()
        for item in raw_solutions:
            if isinstance(item, AuthoredOfficialSolution):
                language = item.language
                code = normalize_source_code(item.code)
                explanation = item.explanation
                acm_code = item.acm_code
                function_code = item.function_code
            elif isinstance(item, dict):
                language = str(item.get("language") or "").strip().lower()
                code = normalize_source_code(str(item.get("code") or ""))
                explanation = str(item.get("explanation") or "").strip()
                raw_acm_code = item.get("acm_code")
                raw_function_code = item.get("function_code")
                acm_code = normalize_source_code(str(raw_acm_code)) if raw_acm_code is not None else None
                function_code = normalize_source_code(str(raw_function_code)) if raw_function_code is not None else None
            else:
                continue
            if not language or language in seen or not Language.is_supported(language):
                continue
            if not code.strip() or not explanation:
                continue
            solution = {"language": language, "code": code, "explanation": explanation}
            if acm_code and acm_code.strip():
                solution["acm_code"] = acm_code
            if function_code and function_code.strip():
                solution["function_code"] = function_code
            normalized.append(solution)
            seen.add(language)
        return normalized

    def _merge_primary_solution_into_solutions(self, draft: ProblemDraft) -> list[dict[str, str]]:
        primary = {
            "language": str(draft.official_solution_language or "python").strip().lower() or "python",
            "code": str(draft.official_solution_code or ""),
            "explanation": str(draft.official_solution_explanation or "").strip(),
        }
        solutions = [primary]
        for solution in self._solutions_from_record(draft):
            if solution["language"] != primary["language"]:
                solutions.append(solution)
        return self._normalize_updated_solutions(solutions)

    def _normalize_updated_testcases(self, raw_testcases: list[dict[str, Any]]) -> list[dict[str, Any]]:
        normalized: list[dict[str, Any]] = []
        for index, testcase in enumerate(raw_testcases, start=1):
            order = testcase.get("order") if isinstance(testcase, dict) else None
            is_hidden = bool(testcase.get("is_hidden"))
            is_sample = False if is_hidden else bool(testcase.get("is_sample"))
            normalized.append(
                {
                    "input": str(testcase.get("input") or ""),
                    "output": str(testcase.get("output") or ""),
                    "io_metadata": testcase.get("io_metadata") if isinstance(testcase.get("io_metadata"), dict) else None,
                    "is_hidden": is_hidden,
                    "is_sample": is_sample,
                    "explanation": self._nullable_text(testcase.get("explanation")),
                    "order": int(order) if order else index,
                }
            )
        return sorted(normalized, key=lambda item: int(item.get("order") or 0))

    def _nullable_text(self, value: Any) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    def _schema_repair_context(
        self,
        payload: ProblemAuthoringRequest | ProblemImportRequest,
        message: str,
        attempt: int,
    ) -> dict[str, Any]:
        return {
            "kind": "schema_repair",
            "attempt": attempt + 1,
            "max_attempts": authoring_repair_attempts() + 1,
            "instruction": "Return a complete replacement JSON object matching the required schema.",
            "safe_error": message,
            "requested_mode": payload.mode,
            "requested_difficulty": payload.difficulty,
            "requested_tags": payload.tags,
            "requested_languages": payload.requested_languages(),
        }

    def _provider_repair_context(
        self,
        payload: ProblemAuthoringRequest | ProblemImportRequest,
        message: str,
        metadata: dict[str, Any],
        attempt: int,
    ) -> dict[str, Any]:
        return {
            "kind": "provider_empty_response_repair",
            "attempt": attempt + 1,
            "max_attempts": authoring_repair_attempts() + 1,
            "instruction": (
                "The previous model response used its output budget before returning JSON content. "
                "Return the complete JSON object immediately, keep reasoning brief, and avoid prose outside JSON."
            ),
            "safe_error": message,
            "finish_reason": metadata.get("finish_reason"),
            "completion_tokens": metadata.get("completion_tokens"),
            "reasoning_tokens": metadata.get("reasoning_tokens"),
            "max_tokens": metadata.get("max_tokens"),
            "requested_mode": payload.mode,
            "requested_difficulty": payload.difficulty,
            "requested_tags": payload.tags,
            "requested_languages": payload.requested_languages(),
        }

    def _validation_repair_context(
        self,
        authored: AuthoredProblemDraft,
        testcases: list[dict[str, Any]],
        report: dict[str, Any],
        attempt: int,
    ) -> dict[str, Any]:
        hidden_values = [
            str(value)
            for testcase in testcases
            if testcase.get("is_hidden")
            for value in (testcase.get("input"), testcase.get("output"))
            if value is not None and str(value).strip()
        ]

        def redact(value: str | None) -> str | None:
            if value is None:
                return None
            text = str(value)
            for secret in hidden_values:
                text = text.replace(secret, "[hidden]")
            return text

        sanitized_solutions = [
            {
                **solution,
                "code": redact(str(solution.get("code") or "")) or "",
                "explanation": redact(str(solution.get("explanation") or "")) or "",
            }
            for solution in self._solutions(authored)
        ]
        failed_checks = [
            {"name": check.get("name"), "message": check.get("message")}
            for check in report.get("checks", [])
            if not check.get("passed")
        ]
        case_results = [record for record in report.get("case_results", []) if isinstance(record, dict)]
        public_results = [
            {
                "case_index": result.get("case_index"),
                "passed": result.get("passed"),
                "status": result.get("status"),
                "error_message": result.get("error_message"),
            }
            for result in case_results
            if result.get("hidden") is False
        ]
        public_samples = [
            {
                "case_index": index,
                "input": testcase.get("input"),
                "expected_output": testcase.get("output"),
                "explanation": testcase.get("explanation"),
            }
            for index, testcase in enumerate(testcases, start=1)
            if not testcase.get("is_hidden")
        ]
        return {
            "kind": "validation_repair",
            "attempt": attempt + 1,
            "max_attempts": authoring_repair_attempts() + 1,
            "instruction": (
                "Return a complete replacement JSON object. Hidden testcase content from the previous draft is omitted; "
                "regenerate any needed public or hidden testcases so the official solution passes all generated tests."
            ),
            "failed_checks": failed_checks,
            "case_summary": report.get("case_summary", {}),
            "public_case_results": public_results,
            "previous_draft_without_hidden_testcases": {
                "title": redact(authored.title),
                "slug_candidate": redact(authored.slug_candidate),
                "description": redact(authored.description),
                "input_format": redact(authored.input_format),
                "output_format": redact(authored.output_format),
                "function_signature": redact(authored.function_signature),
                "difficulty": authored.difficulty,
                "tags": authored.tags,
                "mode": authored.mode,
                "time_limit": authored.time_limit,
                "memory_limit": authored.memory_limit,
                "hint": redact(authored.hint),
                "official_solution_language": authored.official_solution_language,
                "official_solution_code": redact(authored.official_solution_code),
                "official_solution_explanation": redact(authored.official_solution_explanation),
                "official_solutions": sanitized_solutions,
                "time_complexity": redact(authored.time_complexity),
                "space_complexity": redact(authored.space_complexity),
                "public_sample_testcases": public_samples,
                "hidden_testcase_count": sum(1 for testcase in testcases if testcase.get("is_hidden")),
                "validation_notes": redact(authored.validation_notes),
            },
        }

    def _safe_run_context(self, run: AgentRun) -> dict[str, Any]:
        run_input = load_json(run.input_json, {})
        safe_input: dict[str, Any] = {}
        for key, value in run_input.items():
            key_text = str(key)
            if key_text == "raw_material":
                safe_input["raw_material_length"] = len(str(value or ""))
                continue
            safe_input[key_text] = self._safe_run_context_value(value, key_text)
        steps = (
            self.db.query(AgentStep)
            .filter(AgentStep.run_id == run.id)
            .order_by(AgentStep.step_index.asc())
            .all()
        )
        safe_steps = []
        for step in steps:
            output = load_json(step.output_json, {})
            safe_steps.append(
                {
                    "step_index": step.step_index,
                    "step_type": step.step_type,
                    "tool_name": step.tool_name,
                    "status": step.status,
                    "error_message": self._truncate(step.error_message, 300),
                    "finish_reason": output.get("finish_reason"),
                    "raw_length": output.get("raw_length") or output.get("content_len"),
                    "reasoning_tokens": output.get("reasoning_tokens"),
                    "case_count": output.get("case_count"),
                    "summary": output.get("summary"),
                    "passed": output.get("passed"),
                }
            )
        return {
            "id": str(run.id),
            "run_type": run.run_type,
            "status": run.status,
            "model_profile": run.model_profile,
            "locale": run.locale,
            "draft_id": str(run.draft_id) if run.draft_id else None,
            "error_message": self._truncate(run.error_message, 500),
            "input": safe_input,
            "steps": safe_steps,
        }

    @staticmethod
    def _redact_safe_run_context_key(key: str) -> bool:
        normalized = key.lower()
        if normalized in SAFE_RUN_CONTEXT_TOKEN_METRIC_KEYS:
            return False
        if normalized in SAFE_RUN_CONTEXT_REDACT_KEYS:
            return True
        if normalized.endswith("_code") or normalized.endswith("_secret") or normalized.endswith("_password"):
            return True
        if normalized in {"api_key", "api_secret", "password", "secret", "token"}:
            return True
        if normalized.endswith("_token") or normalized.endswith("_tokens") or normalized == "tokens":
            return True
        return False

    def _safe_run_context_value(self, value: Any, key: str | None = None, depth: int = 0) -> Any:
        if key and self._redact_safe_run_context_key(key):
            return f"[redacted {key}; {len(str(value or ''))} chars]"
        if value is None or isinstance(value, bool | int | float):
            return value
        if isinstance(value, str):
            return self._truncate(value, 500)
        if depth >= 4:
            return "[truncated nested value]"
        if isinstance(value, list):
            items = [self._safe_run_context_value(item, key, depth + 1) for item in value[:20]]
            if len(value) > 20:
                items.append(f"[truncated {len(value) - 20} more items]")
            return items
        if isinstance(value, dict):
            output: dict[str, Any] = {}
            entries = list(value.items())[:40]
            for entry_key, entry_value in entries:
                entry_key_text = str(entry_key)
                output[entry_key_text] = self._safe_run_context_value(entry_value, entry_key_text, depth + 1)
            extra_count = len(value) - len(entries)
            if extra_count > 0:
                output["__truncated"] = f"{extra_count} more fields"
            return output
        return self._truncate(value, 500)

    def _truncate(self, value: Any, limit: int) -> str | None:
        if value is None:
            return None
        text = str(value)
        return text if len(text) <= limit else f"{text[:limit]}..."

    def _unique_slug(self, value: str, exclude_draft_id: str | None = None) -> str:
        base = normalize_slug(value)
        candidate = base
        suffix = 2
        while self._slug_exists(candidate, exclude_draft_id):
            candidate = f"{base}-{suffix}"
            suffix += 1
        return candidate

    def _slug_exists(self, slug: str, exclude_draft_id: str | None) -> bool:
        if self.db.query(Problem).filter(Problem.slug == slug).first():
            return True
        query = self.db.query(ProblemDraft).filter(ProblemDraft.slug == slug)
        return any(
            str(draft.id) != str(exclude_draft_id)
            and str(getattr(draft, "status", "")) in SLUG_RESERVED_DRAFT_STATUSES
            for draft in query.all()
        )

    def _get_draft(self, draft_id: str) -> ProblemDraft:
        draft = self.db.query(ProblemDraft).filter(ProblemDraft.id == draft_id).first()
        if not draft:
            raise LookupError("Problem draft not found")
        return draft

    def _ensure_run_access(self, run: AgentRun, current_user: User) -> None:
        if str(getattr(current_user, "role", "")) == "admin":
            return
        if str(run.created_by) == str(current_user.id):
            return
        raise PermissionError("Can only access your own agent runs")

    def record_human_evaluation(
        self,
        run_id: str,
        payload: AgentHumanEvaluationRequest,
        current_user: User,
    ) -> AgentStep:
        run = self.db.query(AgentRun).filter(AgentRun.id == run_id).first()
        if not run:
            raise LookupError("Agent run not found")
        self._ensure_run_access(run, current_user)
        step = self._add_step(
            run,
            "human_evaluation",
            "admin_reviewer",
            {
                "reviewer_id": str(current_user.id),
                "automated_quality_score": self._latest_quality_score(run),
            },
            payload.model_dump(),
            "succeeded",
        )
        self.db.commit()
        self.db.refresh(step)
        return step

    def _latest_quality_score(self, run: AgentRun) -> int | None:
        steps = (
            self.db.query(AgentStep)
            .filter(AgentStep.run_id == run.id)
            .order_by(AgentStep.step_index.desc())
            .all()
        )
        for step in steps:
            if step.step_type != "quality_gate":
                continue
            value = load_json(step.output_json, {}).get("score")
            try:
                return int(value)
            except (TypeError, ValueError):
                return None
        return None

    def _add_step(
        self,
        run: AgentRun,
        step_type: str,
        tool_name: str,
        input_data: dict[str, Any],
        output_data: dict[str, Any],
        status: str,
        error_message: str | None = None,
    ) -> AgentStep:
        latest_step = (
            self.db.query(AgentStep)
            .filter(AgentStep.run_id == run.id)
            .order_by(AgentStep.step_index.desc())
            .first()
        )
        current_max = latest_step.step_index if latest_step else 0
        step = AgentStep(
            id=uuid.uuid4(),
            run_id=run.id,
            step_index=current_max + 1,
            step_type=step_type,
            tool_name=tool_name,
            input_json=dump_json(input_data),
            output_json=dump_json(output_data),
            status=status,
            error_message=error_message,
        )
        self.db.add(step)
        self.db.flush()
        return step

    def _commit_trace(self, run: AgentRun) -> None:
        self.db.commit()
        self.db.refresh(run)

    def _fail_run(self, run: AgentRun, message: str, step_type: str) -> None:
        self._add_step(run, step_type, "problem_authoring_agent", {}, {}, "failed", message)
        run.status = "failed"
        run.error_message = message
        run.finished_at = utc_now()
        self.db.commit()

    def _add_approval_step(
        self,
        draft: ProblemDraft,
        current_user: User,
        status: str,
        output_data: dict[str, Any],
    ) -> None:
        run = self.db.query(AgentRun).filter(AgentRun.draft_id == draft.id).order_by(AgentRun.created_at.desc()).first()
        if not run:
            run = AgentRun(
                id=uuid.uuid4(),
                run_type="problem_authoring",
                status="succeeded",
                input_json="{}",
                output_json="{}",
                model_profile="manual",
                locale=normalize_locale(current_user.locale),
                created_by=current_user.id,
                draft_id=draft.id,
                finished_at=utc_now(),
            )
            self.db.add(run)
            self.db.flush()
        self._add_step(
            run,
            "approval",
            "admin",
            {"draft_id": str(draft.id), "admin_id": str(current_user.id)},
            output_data,
            status,
        )

    def _validation_step_output(self, report: dict[str, Any]) -> dict[str, Any]:
        return {
            "passed": report["passed"],
            "summary": report["summary"],
            "public_sample_count": report["public_sample_count"],
            "hidden_testcase_count": report["hidden_testcase_count"],
            "case_summary": report.get("case_summary", {}),
            "mutation_testing": report.get("mutation_testing", {}),
            "failed_checks": [check["name"] for check in report["checks"] if not check["passed"]],
        }
