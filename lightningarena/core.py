"""Serializable contracts. All durations are seconds unless explicitly suffixed."""

import hashlib
import json
from dataclasses import asdict, dataclass, field
from typing import Any


def canonical(data) -> str:
    return json.dumps(
        data, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
    )


def digest(data) -> str:
    return hashlib.sha256(canonical(data).encode()).hexdigest()


class InvalidTaskError(ValueError):
    pass


class InvalidCandidateError(ValueError):
    pass


class InfrastructureError(RuntimeError):
    pass


class BudgetExceededError(RuntimeError):
    pass


@dataclass(frozen=True)
class Budget:
    steps: int = 40
    calls: int = 48
    tests: int = 10
    seconds: float = 180
    command_ms: int = 5000
    output_chars: int = 8192
    tokens: int = 100000
    stall_limit: int = 4

    def __post_init__(self):
        import math

        for name, value in asdict(self).items():
            if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
                raise ValueError(f"Invalid budget: {name}")
            if name != "seconds" and not isinstance(value, int):
                raise ValueError(f"Expected integer: {name}")


@dataclass(frozen=True)
class Action:
    type: str
    args: dict[str, Any] = field(default_factory=dict)

    def payload(self):
        return {**self.args, "type": self.type}

    @classmethod
    def parse(cls, value):
        if not isinstance(value, dict) or not isinstance(value.get("type"), str):
            raise ValueError("Expected one action object")
        return cls(value["type"], {k: v for k, v in value.items() if k != "type"})


@dataclass(frozen=True)
class Observation:
    ok: bool
    text: str
    version: str
    remaining: dict[str, int]
    truncated: bool = False


@dataclass(frozen=True)
class StepResult:
    observation: Observation
    terminated: bool = False
    truncated: bool = False
    reason: str | None = None
