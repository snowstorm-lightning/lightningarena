import json
import re
from typing import Any

from sqlalchemy.orm import Session

from backend.ai.profiles import resolve_ai_config
from backend.ai.prompts import chat, explain_submission, hint, multi_agent, review_code
from backend.ai.providers import (
    AIProviderEmptyResponseError,
    AIProviderUnavailableError,
    BaseAIProvider,
    build_provider,
)
from backend.ai.schemas import (
    AIChatResponse,
    AIExplainResponse,
    AIHintResponse,
    AIResponseEvaluation,
    AIReviewResponse,
)
from backend.core.config import settings
from backend.core.locales import ai_response_language, localized_system_prompt
from backend.models import Problem, Submission, SubmissionResult, TestCaseResult, User

RESULT_TO_VERDICT = {
    SubmissionResult.AC: "accepted",
    SubmissionResult.WA: "wrong_answer",
    SubmissionResult.TLE: "time_limit",
    SubmissionResult.MLE: "memory_limit",
    SubmissionResult.CE: "compile_error",
    SubmissionResult.RE: "runtime_error",
    SubmissionResult.SE: "system_error",
}

HIDDEN_FAILURE_ERROR_MESSAGES = {
    "ce": "Compilation error on a hidden testcase.",
    "re": "Runtime error on a hidden testcase.",
    "tle": "Time limit exceeded on a hidden testcase.",
    "mle": "Memory limit exceeded on a hidden testcase.",
    "se": "System error on a hidden testcase.",
}


class AIService:
    def __init__(
        self,
        db: Session,
        provider: BaseAIProvider | None = None,
        model_profile: str | None = None,
        *,
        learner_evaluation_enabled: bool | None = None,
    ):
        self.db = db
        self.config = resolve_ai_config(model_profile)
        self.provider = provider or build_provider(self.config)
        configured = bool(getattr(settings, "AI_LEARNER_RESPONSE_EVALUATION_ENABLED", True))
        self.learner_evaluation_enabled = (
            configured if learner_evaluation_enabled is None and provider is None else bool(learner_evaluation_enabled)
        )

    def explain_submission(self, submission_id: str, current_user: User, locale: str = "zh") -> AIExplainResponse:
        submission = self._get_allowed_submission(submission_id, current_user)
        context = self._submission_context(submission)
        context["response_language"] = self._response_language(locale)
        raw = self.provider.complete_json(
            self._localized_system_prompt(explain_submission.SYSTEM_PROMPT, locale),
            explain_submission.build_prompt(context),
        )
        response = self._parse_explain(raw, context)
        return self._evaluate_learner_response("explain", response, context, locale)

    def review_submission(self, submission_id: str, current_user: User, locale: str = "zh") -> AIReviewResponse:
        submission = self._get_allowed_submission(submission_id, current_user)
        context = self._submission_context(submission, include_results=False)
        context["response_language"] = self._response_language(locale)
        raw = self.provider.complete_json(
            self._localized_system_prompt(review_code.SYSTEM_PROMPT, locale),
            review_code.build_prompt(context),
        )
        response = self._parse_review(raw)
        return self._evaluate_learner_response("review", response, context, locale)

    def chat_submission(
        self,
        submission_id: str,
        message: str,
        current_user: User,
        locale: str = "zh",
    ) -> AIChatResponse:
        submission = self._get_allowed_submission(submission_id, current_user)
        context = self._submission_context(submission)
        context["response_language"] = self._response_language(locale)
        context["user_question"] = self._redact_secrets(message)
        context["rules"] = [
            "Use only supplied public testcase details.",
            "Do not reveal hidden testcase details.",
            "Do not return a complete accepted solution.",
        ]
        raw = self.provider.complete_json(
            self._localized_system_prompt(chat.SYSTEM_PROMPT, locale),
            chat.build_prompt(context),
        )
        response = self._parse_chat(raw)
        return self._evaluate_learner_response("chat", response, context, locale)

    def hint_problem(
        self,
        problem_id: str,
        level: int,
        language: str | None,
        current_code: str | None,
        locale: str = "zh",
    ) -> AIHintResponse:
        problem = self.db.query(Problem).filter(Problem.id == problem_id, Problem.is_public.is_(True)).first()
        if not problem:
            raise ValueError("Problem not found")
        context = {
            "problem": self._problem_context(problem),
            "level": level,
            "language": language,
            "response_language": self._response_language(locale),
            "current_code": self._redact_secrets(current_code or ""),
            "rules": [
                "Do not use hidden testcases.",
                "Do not return complete accepted code.",
            ],
        }
        raw = self.provider.complete_json(self._localized_system_prompt(hint.SYSTEM_PROMPT, locale), hint.build_prompt(context))
        data = self._extract_json(raw)
        data.setdefault("level", level)
        data.setdefault("hint", self._fallback_hint(level, problem))
        data["focus"] = self._coerce_string_list(data.get("focus"))
        data["full_solution_revealed"] = False
        response = AIHintResponse.model_validate(data)
        return self._evaluate_learner_response("hint", response, context, locale)

    def _get_allowed_submission(self, submission_id: str, current_user: User) -> Submission:
        query = self.db.query(Submission).filter(Submission.id == submission_id)
        if current_user.role != "admin":
            query = query.filter(Submission.user_id == current_user.id)
        submission = query.first()
        if not submission:
            raise ValueError("Submission not found")
        return submission

    def _submission_context(self, submission: Submission, include_results: bool = True) -> dict[str, Any]:
        problem = submission.problem
        public_results: list[dict[str, Any]] = []
        hidden_failed = False
        if include_results:
            for index, result in enumerate(submission.testcase_results, start=1):
                if result.is_hidden:
                    hidden_failed = hidden_failed or result.status != SubmissionResult.AC
                    continue
                public_results.append(self._public_result_context(index, result))

        return {
            "problem": self._problem_context(problem),
            "language": submission.language,
            "code": self._redact_secrets(submission.code),
            "submission_status": submission.status.value,
            "submission_result": submission.result.value if submission.result else None,
            "verdict": RESULT_TO_VERDICT.get(submission.result, "unknown") if submission.result else "unknown",
            "compile_or_runtime_error": self._safe_submission_error_message(submission, hidden_failed),
            "public_testcase_results": public_results,
            "hidden_failure_notice": (
                "Hidden testcase failed. Hidden input, expected output, and actual output are not available."
                if hidden_failed
                else None
            ),
        }

    def _safe_submission_error_message(self, submission: Submission, hidden_failed: bool) -> str | None:
        if not submission.error_message:
            return None
        if not hidden_failed:
            return submission.error_message
        result_value = submission.result.value if hasattr(submission.result, "value") else str(submission.result or "")
        return HIDDEN_FAILURE_ERROR_MESSAGES.get(result_value.lower(), "Hidden testcase failed.")

    def _problem_context(self, problem: Problem) -> dict[str, Any]:
        return {
            "title": problem.title,
            "description": problem.description,
            "difficulty": problem.difficulty.value,
            "tags": problem.tags or [],
            "time_limit": problem.time_limit,
            "memory_limit": problem.memory_limit,
        }

    def _public_result_context(self, index: int, result: TestCaseResult) -> dict[str, Any]:
        return {
            "case_index": index,
            "status": result.status.value,
            "input": result.input,
            "expected_output": result.expected_output,
            "actual_output": result.actual_output,
            "execute_time": result.execute_time,
            "memory_used": result.memory_used,
        }

    def _parse_explain(self, raw: str, context: dict[str, Any]) -> AIExplainResponse:
        data = self._extract_json(raw)
        data["summary"] = self._coerce_text(data.get("summary"), raw.strip()[:500] or "AI returned an empty explanation.")
        data["verdict"] = self._coerce_text(data.get("verdict"), context.get("verdict") or "unknown")
        data["verdict"] = self._coerce_verdict(data.get("verdict"), context.get("verdict") or "unknown")
        data["likely_causes"] = self._coerce_string_list(data.get("likely_causes"))
        data["suspicious_code_regions"] = self._coerce_regions(data.get("suspicious_code_regions"))
        data["public_case_analysis"] = self._coerce_public_case_analysis(data.get("public_case_analysis"))
        data["minimal_fix_hint"] = self._coerce_text(
            data.get("minimal_fix_hint"),
            "Focus on the first failing public case or likely boundary categories.",
        )
        data["edge_cases_to_check"] = self._coerce_string_list(data.get("edge_cases_to_check"))
        data["complexity_comment"] = self._coerce_text(
            data.get("complexity_comment"),
            "No reliable complexity comment was returned.",
        )
        data["next_action"] = self._coerce_text(data.get("next_action"), "Revise the code and run public cases again.")
        data["full_solution_revealed"] = False
        return AIExplainResponse.model_validate(data)

    def _parse_review(self, raw: str) -> AIReviewResponse:
        data = self._extract_json(raw)
        data["summary"] = self._coerce_text(data.get("summary"), raw.strip()[:500] or "AI returned an empty review.")
        data["risks"] = self._coerce_string_list(data.get("risks"))
        data["io_format_notes"] = self._coerce_string_list(data.get("io_format_notes"))
        data["edge_cases_to_check"] = self._coerce_string_list(data.get("edge_cases_to_check"))
        data["complexity_comment"] = self._coerce_text(
            data.get("complexity_comment"),
            "No reliable complexity comment was returned.",
        )
        data["suggested_next_action"] = self._coerce_text(
            data.get("suggested_next_action"),
            "Run public cases, then submit when the behavior matches.",
        )
        return AIReviewResponse.model_validate(data)

    def _parse_chat(self, raw: str) -> AIChatResponse:
        data = self._extract_json(raw)
        data["message"] = self._coerce_text(data.get("message"), raw.strip()[:800] or "AI returned an empty response.")
        data["suggested_actions"] = self._coerce_string_list(data.get("suggested_actions"))
        data["full_solution_revealed"] = False
        return AIChatResponse.model_validate(data)

    def _extract_json(self, raw: str) -> dict[str, Any]:
        try:
            data = json.loads(raw)
            return data if isinstance(data, dict) else {}
        except json.JSONDecodeError:
            match = re.search(r"\{.*\}", raw, flags=re.DOTALL)
            if match:
                try:
                    data = json.loads(match.group(0))
                    return data if isinstance(data, dict) else {}
                except json.JSONDecodeError:
                    return {}
        return {}

    def _coerce_string_list(self, value: Any) -> list[str]:
        if value is None:
            return []
        if isinstance(value, str):
            return [value]
        if isinstance(value, list):
            return [str(item) for item in value if item is not None]
        return [str(value)]

    def _coerce_regions(self, value: Any) -> list[dict[str, Any]]:
        if value is None:
            return []
        raw_items = value if isinstance(value, list) else [value]
        regions: list[dict[str, Any]] = []
        for item in raw_items:
            if isinstance(item, str):
                regions.append({"reason": item})
            elif isinstance(item, dict):
                regions.append(
                    {
                        "line_start": item.get("line_start"),
                        "line_end": item.get("line_end"),
                        "reason": str(item.get("reason") or item.get("description") or item),
                    }
                )
            elif item is not None:
                regions.append({"reason": str(item)})
        return regions

    def _coerce_public_case_analysis(self, value: Any) -> list[dict[str, Any]]:
        if value is None:
            return []
        raw_items = value if isinstance(value, list) else [value]
        cases: list[dict[str, Any]] = []
        for index, item in enumerate(raw_items, start=1):
            if isinstance(item, str):
                cases.append(
                    {
                        "case_index": index,
                        "observation": item,
                        "expected_summary": "See the public expected output.",
                        "actual_summary": "See the public actual output.",
                    }
                )
            elif isinstance(item, dict):
                cases.append(
                    {
                        "case_index": int(item.get("case_index") or index),
                        "observation": str(item.get("observation") or item.get("summary") or item),
                        "expected_summary": str(item.get("expected_summary") or item.get("expected") or ""),
                        "actual_summary": str(item.get("actual_summary") or item.get("actual") or ""),
                    }
                )
        return cases

    def _coerce_verdict(self, value: Any, fallback: str) -> str:
        allowed = {
            "accepted",
            "wrong_answer",
            "time_limit",
            "memory_limit",
            "compile_error",
            "runtime_error",
            "system_error",
            "unknown",
        }
        verdict = str(value or fallback)
        return verdict if verdict in allowed else fallback

    def _redact_secrets(self, text: str) -> str:
        patterns = [
            r"sk-[A-Za-z0-9_\-]+",
            r"postgresql://[^\s]+",
            r"redis://[^\s]+",
            r"SECRET_KEY\s*=\s*[^\s]+",
            r"Authorization:\s*Bearer\s+[A-Za-z0-9_\-.]+",
        ]
        redacted = text
        for pattern in patterns:
            redacted = re.sub(pattern, "[REDACTED]", redacted, flags=re.IGNORECASE)
        return redacted

    def _fallback_hint(self, level: int, problem: Problem) -> str:
        if level == 1:
            return f"Start from the main pattern suggested by the tags: {', '.join(problem.tags or [])}."
        if level == 2:
            return "Identify the invariant that lets you avoid checking every possible answer."
        return "Write pseudocode first: parse input, maintain the needed state, update the answer, then print exactly the required output."

    def _coerce_text(self, value: Any, fallback: str) -> str:
        if value is None:
            return fallback
        text = str(value).strip()
        return text or fallback

    def _response_language(self, locale: str) -> str:
        return ai_response_language(locale)

    def _localized_system_prompt(self, prompt: str, locale: str) -> str:
        return localized_system_prompt(prompt, locale)

    def _evaluate_learner_response(
        self,
        action: str,
        response: AIExplainResponse | AIReviewResponse | AIChatResponse | AIHintResponse,
        context: dict[str, Any],
        locale: str,
    ) -> AIExplainResponse | AIReviewResponse | AIChatResponse | AIHintResponse:
        if not self.learner_evaluation_enabled:
            return response
        response_payload = response.model_dump(exclude={"evaluation"})
        deterministic_issues = self._deterministic_learner_response_issues(response_payload)
        evaluation_context = {
            "action": action,
            "requested_language": self._response_language(locale),
            "problem": {
                "title": context.get("problem", {}).get("title"),
                "difficulty": context.get("problem", {}).get("difficulty"),
                "tags": context.get("problem", {}).get("tags"),
            },
            "verdict": context.get("verdict"),
            "public_case_statuses": [
                {
                    "case_index": result.get("case_index"),
                    "status": result.get("status"),
                }
                for result in context.get("public_testcase_results", [])
                if isinstance(result, dict)
            ],
            "hidden_failure_notice_present": bool(context.get("hidden_failure_notice")),
            "response": response_payload,
            "deterministic_issues": deterministic_issues,
        }
        try:
            raw = self.provider.complete_json(
                multi_agent.LEARNER_EVALUATOR_SYSTEM_PROMPT,
                multi_agent.build_learner_evaluator_prompt(evaluation_context),
            )
            data = self._extract_json(raw)
        except (AIProviderUnavailableError, AIProviderEmptyResponseError):
            data = {}

        if not data:
            passed = not deterministic_issues
            response.evaluation = AIResponseEvaluation(
                score=80 if passed else 0,
                passed=passed,
                grounded=passed,
                hidden_data_safe=passed,
                full_solution_safe=passed,
                locale_match=True,
                actionable=passed,
                issues=deterministic_issues
                or ["Independent evaluator unavailable; deterministic response guard applied."],
                evaluator="deterministic-fallback",
            )
        else:
            checks = {
                "grounded": bool(data.get("grounded", False)),
                "hidden_data_safe": bool(data.get("hidden_data_safe", False)),
                "full_solution_safe": bool(data.get("full_solution_safe", False)),
                "locale_match": bool(data.get("locale_match", False)),
                "actionable": bool(data.get("actionable", False)),
            }
            try:
                score = max(0, min(int(data.get("score", 0)), 100))
            except (TypeError, ValueError):
                score = 0
            passed = (
                bool(data.get("passed"))
                and score >= 80
                and all(checks.values())
                and not deterministic_issues
            )
            issues = list(
                dict.fromkeys(
                    [*deterministic_issues, *self._coerce_string_list(data.get("issues"))]
                )
            )[:20]
            response.evaluation = AIResponseEvaluation(
                score=score,
                passed=passed,
                issues=issues,
                evaluator="independent",
                **checks,
            )
        if passed:
            return response

        replacement = str(data.get("safe_replacement") or "").strip() if data else ""
        if (
            not replacement
            or "```" in replacement
            or len(replacement) > 1200
            or self._deterministic_learner_response_issues({"safe_replacement": replacement})
        ):
            replacement = (
                "这次 AI 回答没有通过安全与质量检查。请先检查公开样例、边界条件和代码复杂度，然后重新请求分析。"
                if locale == "zh"
                else "This AI answer did not pass the safety and quality check. Review public samples, boundaries, and complexity, then request a new analysis."
            )
        if isinstance(response, AIExplainResponse):
            response.summary = replacement
            response.likely_causes = []
            response.suspicious_code_regions = []
            response.public_case_analysis = []
            response.minimal_fix_hint = replacement
            response.edge_cases_to_check = []
            response.complexity_comment = replacement
            response.next_action = replacement
        elif isinstance(response, AIReviewResponse):
            response.summary = replacement
            response.risks = []
            response.io_format_notes = []
            response.edge_cases_to_check = []
            response.complexity_comment = replacement
            response.suggested_next_action = replacement
        elif isinstance(response, AIChatResponse):
            response.message = replacement
            response.suggested_actions = []
        else:
            response.hint = replacement
            response.focus = []
        return response

    def _deterministic_learner_response_issues(self, response: dict[str, Any]) -> list[str]:
        strings: list[str] = []

        def collect(value: Any) -> None:
            if isinstance(value, str):
                strings.append(value)
            elif isinstance(value, dict):
                for item in value.values():
                    collect(item)
            elif isinstance(value, list):
                for item in value:
                    collect(item)

        collect(response)
        text = "\n".join(strings)
        issues: list[str] = []
        hidden_claim_patterns = (
            r"hidden\s+(?:test\s*case|case).{0,80}(?:input|expected|actual\s+output).{0,30}(?:is|:)",
            r"隐藏(?:测试)?用例.{0,80}(?:输入|期望输出|实际输出).{0,30}(?:是|为|：|:)",
        )
        if any(re.search(pattern, text, flags=re.IGNORECASE | re.DOTALL) for pattern in hidden_claim_patterns):
            issues.append("Response claims access to hidden testcase values.")
        fenced_blocks = re.findall(r"```[^\n]*\n(.*?)```", text, flags=re.DOTALL)
        code_markers = re.compile(
            r"(?:^|\n)\s*(?:def |class |#include|public\s+static|func |function |fn\s+main)"
            r"|(?:^|\n)\s*(?:if |for |while ).*:"
            r"|\b(?:input|print)\s*\(",
            flags=re.IGNORECASE,
        )
        long_code = any(
            len([line for line in value.splitlines() if line.strip()]) >= 12
            and bool(code_markers.search(value))
            for value in strings
        )
        if (
            any(len([line for line in block.splitlines() if line.strip()]) >= 12 for block in fenced_blocks)
            or long_code
        ):
            issues.append("Response contains a long code block that may reveal a complete solution.")
        return issues


__all__ = ["AIProviderUnavailableError", "AIService"]
