"""Evaluate frozen candidates against controller-held cases in fresh containers."""

import asyncio
import json
import math
import os
import random
import secrets
from dataclasses import dataclass
from pathlib import Path

from lightningarena.core import InfrastructureError, InvalidTaskError, digest
from lightningarena.evaluation.algorithm import Case, outputs_match
from lightningarena.evaluation.function_mode import wrap_function_submission
from lightningarena.runtime.async_docker import Runtime
from lightningarena.runtime.docker import execute_program

MEAN_DRIVER = """import json
from src.stats import mean
print(json.dumps(mean(json.loads(input())), allow_nan=False))
"""


@dataclass(frozen=True)
class Evaluation:
    verdict: str
    version: str
    checks_digest: str
    candidate_digest: str

    @property
    def reward(self):
        return 1 if self.verdict == "ac" else 0


def private_seed(path: Path):
    """Keep randomly generated example assessment material outside the public run directory."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.is_symlink():
        raise InvalidTaskError("Invalid assessment material")
    if not path.exists():
        tmp = path.with_name(secrets.token_hex(16))
        try:
            with os.fdopen(os.open(tmp, os.O_CREAT | os.O_WRONLY | os.O_EXCL, 0o600), "wb") as f:
                f.write(secrets.token_bytes(32))
            try:
                os.link(tmp, path)
            except FileExistsError:
                pass
        finally:
            tmp.unlink(missing_ok=True)
    data = path.read_bytes()
    if len(data) != 32:
        raise InvalidTaskError("Invalid assessment material")
    return data


def example_cases(task, seed):
    """Generate repeatable additional checks locally, separately from distributed samples."""
    rng = random.Random(seed)
    if task.id == "two-sum" and task.kind == "algorithm":
        for size, repeated in [(5, False), (7, True), (9, False)]:
            while True:
                values = rng.sample(range(-100, 101), size)
                i, j = sorted(rng.sample(range(size), 2))
                if repeated:
                    values[i] = values[j]
                target = values[i] + values[j]
                pairs = [
                    (a, b) for b in range(size) for a in range(b) if values[a] + values[b] == target
                ]
                if len(pairs) == 1:
                    break
            prefix = (
                json.dumps(values)
                if task.interface == "function"
                else f"{size}\n" + " ".join(map(str, values))
            )
            yield Case(f"{prefix}\n{target}", json.dumps([i, j]), True)
    elif task.id == "stats" and task.kind == "repository":
        for size in (0, 1, 4, 7):
            values = rng.sample(range(-500, 501), size)
            if size > 1 and sum(values) % size == 0:
                values[-1] += 1
            expected = math.fsum(values) / size if values else 0.0
            yield Case(json.dumps(values), json.dumps(expected), True)
    else:
        raise InvalidTaskError("No example evaluator for this task")


def run_mean(session, files, stdin, timeout):
    session.populate(
        {**{p: text.encode() for p, text in files.items()}, "input.txt": stdin.encode()}
    )
    result = session.run(
        ["sh", "-c", 'exec python -B -c "$1" < input.txt', "arena", MEAN_DRIVER], timeout
    )
    status = "tle" if result.timed_out else "re" if result.exit_code or result.truncated else "ac"
    return {"status": status, "output": result.output}


def algorithm_program(task, code):
    """Use the same Python entry point for public feedback and independent checks."""
    if task.interface == "stdio":
        return code
    if task.interface == "function":
        try:
            return wrap_function_submission(
                code,
                "python",
                task.id,
                task.signature,
                json_result=bool(task.signature and "->" not in task.signature),
            )
        except ValueError:
            raise InvalidTaskError("Missing or invalid function signature") from None
    raise InvalidTaskError("Expected function or stdio")


def _same_json(left, right):
    # Python equality alone considers True equal to 1, even in nested lists.
    if isinstance(left, bool) or isinstance(right, bool):
        return left is right
    if isinstance(left, list) and isinstance(right, list):
        return len(left) == len(right) and all(
            _same_json(a, b) for a, b in zip(left, right, strict=True)
        )
    if isinstance(left, dict) and isinstance(right, dict):
        return left.keys() == right.keys() and all(_same_json(left[k], right[k]) for k in left)
    return left == right


def algorithm_matches(task, actual, expected):
    """Compare JSON values or OJ text, retaining the strict Two Sum index contract."""
    try:
        if task.id == "two-sum":
            value = json.loads(actual)
            return (
                isinstance(value, list)
                and all(isinstance(index, int) and not isinstance(index, bool) for index in value)
                and outputs_match(actual, expected)
            )
        try:
            left, right = json.loads(actual), json.loads(expected)
        except ValueError:
            return outputs_match(actual, expected)
        return _same_json(left, right)
    except (ValueError, OverflowError, RecursionError):
        return False


class Evaluator:
    def __init__(
        self,
        task,
        *,
        runtime=None,
        cases=None,
        version="examples-v1",
        private_dir=Path(".arena/private"),
        time_ms=1500,
        seconds=60,
    ):
        self.task = task
        self.runtime = runtime or Runtime(role="evaluation")
        self.time_ms = time_ms
        self.seconds = seconds
        self.version = version
        if cases is None:
            seed = private_seed(Path(private_dir) / f"{task.fingerprint}.seed")
            cases = example_cases(task, seed)
        self._cases = tuple(cases)
        if not self._cases:
            raise InvalidTaskError("Empty evaluation")
        self.checks_digest = digest([(c.input, c.output) for c in self._cases])

    async def evaluate(self, candidate):
        verdict = "ac"
        try:
            files = candidate.restore(self.task)
            code = files.get("solution.py")
            if self.task.kind == "algorithm":
                code = algorithm_program(self.task, code)
            async with asyncio.timeout(self.seconds):
                for case in self._cases:
                    if self.task.interface:
                        result = await self.runtime.once(
                            execute_program, code, "python", case.input, self.time_ms
                        )
                    else:
                        result = await self.runtime.once(run_mean, files, case.input, self.time_ms)
                    status = result["status"]
                    if status == "se":
                        raise InfrastructureError("Judge service failed")
                    if status == "ac" and not self._matches(
                        result["output"].strip(), case.output.strip()
                    ):
                        status = "wa"
                    if verdict == "ac":
                        verdict = status
            return Evaluation(verdict, self.version, self.checks_digest, candidate.sha256)
        finally:
            await self.runtime.close()

    def _matches(self, actual, expected):
        if self.task.interface:
            return algorithm_matches(self.task, actual, expected)
        try:
            value = json.loads(actual)
            return (
                isinstance(value, float | int)
                and not isinstance(value, bool)
                and math.isclose(value, float(expected), abs_tol=1e-10)
            )
        except (ValueError, OverflowError, RecursionError):
            return False
