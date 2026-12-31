"""Algorithm task snapshots, comparison and scoring shared by the SDK and OJ."""

import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import docker

from lightningarena.evaluation.function_mode import wrap_function_submission
from lightningarena.runtime.docker import DEFAULT_IMAGE, DockerSession, execute_program


@dataclass(frozen=True)
class Case:
    input: str
    output: str
    is_hidden: bool = False
    score: int = 0


@dataclass(frozen=True)
class AlgorithmTask:
    slug: str
    interface: str
    cases: tuple[Case, ...]
    language: str = "python"
    signature: str | None = None
    time_ms: int = 1000
    memory_mb: int = 256


def io_view(metadata: dict, mode: str | None, stdin: str, expected: str):
    view = metadata.get(mode)
    if isinstance(view, dict) and view.get("input") is not None and view.get("output") is not None:
        return str(view["input"]), str(view["output"]), mode
    return str(stdin), str(expected), mode


def outputs_match(actual_output: str, expected_output: str) -> bool:
    if actual_output == expected_output:
        return True
    actual_is_json, actual_json = _json_value(actual_output)
    expected_is_json, expected_json = _json_value(expected_output)
    if expected_is_json and isinstance(expected_json, str) and actual_output == expected_json:
        return True
    if actual_is_json and isinstance(actual_json, str) and expected_output == actual_json:
        return True
    if actual_is_json and expected_is_json:
        return actual_json == expected_json
    return False


def _json_value(value: str) -> tuple[bool, Any]:
    try:
        return True, json.loads(value)
    except (ValueError, RecursionError):
        return False, None


def _hidden_failure_error_message(status: str) -> str | None:
    status_value = str(status or "wa").lower()
    messages = {
        "ce": "Compilation error on a hidden testcase.",
        "re": "Runtime error on a hidden testcase.",
        "tle": "Time limit exceeded on a hidden testcase.",
        "mle": "Memory limit exceeded on a hidden testcase.",
        "se": "System error on a hidden testcase.",
    }
    return messages.get(status_value)


def judge_cases(
    cases: tuple[Case, ...], execute: Callable, *, full=True, on_case=None
) -> dict[str, Any]:
    """Execute in order. Fail fast on public failures in full submissions only."""
    if not cases:
        raise ValueError("Missing cases")
    verdict, error = "ac", None
    elapsed = score = 0
    peak = None
    for index, case in enumerate(cases):
        result = dict(execute(case.input))
        status = result["status"]
        if status == "ac" and not outputs_match(
            (result.get("output") or "").strip(), case.output.strip()
        ):
            status = result["status"] = "wa"
        if case.is_hidden:
            result["output"] = None
            result["error_message"] = _hidden_failure_error_message(status)
        if status == "ac":
            score += case.score
        elif verdict in {"ac", "wa"} or status == "se":
            verdict = status
            error = result.get("error_message") if status != "wa" else None
        elapsed += result.get("execute_time") or 0
        memory = result.get("memory_used")
        if memory is not None:
            peak = max(peak or 0, memory)
        if on_case:
            on_case(index, case, result)
        if full and status != "ac" and not case.is_hidden:
            break
    return {
        "result": verdict,
        "error_message": error,
        "execute_time": elapsed,
        "memory_used": peak,
        "score": score,
    }


def judge(task: AlgorithmTask, code: str, *, image=DEFAULT_IMAGE, session_factory=None):
    """Compare a source snapshot against trusted cases without any platform services."""
    if task.interface == "function":
        code = wrap_function_submission(code, task.language, task.slug, task.signature)
    elif task.interface != "stdio":
        raise ValueError("Expected function or stdio")

    client = None
    try:
        if session_factory is None:
            client = docker.from_env()

        def execute(stdin):
            session = (
                session_factory()
                if session_factory
                else DockerSession(client, image, memory_mb=task.memory_mb)
            )
            with session:
                return execute_program(session, code, task.language, stdin, task.time_ms)

        return judge_cases(task.cases, execute)
    finally:
        if client is not None:
            client.close()
