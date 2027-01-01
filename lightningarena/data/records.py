"""Internal, permissioned programming samples. A public Task is a strict projection."""

import re
import unicodedata
from dataclasses import asdict, dataclass
from typing import Any

from lightningarena.core import digest
from lightningarena.data.lineage import ObjectRef
from lightningarena.evaluation.algorithm import Case
from lightningarena.evaluation.independent import Evaluator
from lightningarena.tasks import Task

SPLITS = ("train", "validation", "test", "demo", "prompt", "regression")
USES = ("evaluate", "train", "export", "external_model")


def identifier(value: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,127}", value):
        raise ValueError("Expected a lowercase identifier")
    return value


def _text(value, *, required=False):
    if (
        not isinstance(value, str)
        or len(value.encode()) > 131072
        or "\0" in value
        or (required and not value.strip())
    ):
        raise ValueError("Expected bounded text")
    return value


def _cases(items, *, hidden):
    if not isinstance(items, tuple | list) or len(items) > 1024:
        raise ValueError("Invalid case list")
    cases = {}
    for item in items:
        if not isinstance(item, dict) or item.get("is_hidden", hidden) is not hidden:
            raise ValueError("Incompatible case visibility")
        case = Case(_text(item.get("input")), _text(item.get("output")), is_hidden=hidden)
        if cases.setdefault(case.input, case) != case:
            raise ValueError("Conflicting case expectations")
    return tuple(cases.values())


def permissions(uses):
    if not isinstance(uses, tuple | list) or any(use not in USES for use in uses):
        raise ValueError("Unknown permission")
    return tuple(sorted(set(uses)))


@dataclass(frozen=True)
class RawRecord:
    provider: str
    location: str
    revision: str
    source_id: str
    sha256: str
    license: str
    subset: str = ""
    file: str = ""

    @property
    def ref(self):
        key = digest([self.provider, self.location, self.subset, self.file, self.source_id])
        return ObjectRef("arena", "raw_record", key, self.revision or self.sha256, self.sha256)


@dataclass(frozen=True)
class Example:
    id: str
    instruction: str
    source: RawRecord
    group_id: str
    split: str
    allowed_uses: tuple[str, ...]
    solution: str = ""
    interface: str = "function"
    signature: str | None = None
    starter: str = ""
    samples: tuple[Case, ...] = ()
    checks: tuple[Case, ...] = ()
    issues: tuple[str, ...] = ()

    @classmethod
    def from_row(cls, row: dict[str, Any], source: RawRecord, *, split, allowed_uses):
        if not isinstance(row, dict) or row.get("language", "python") != "python":
            raise ValueError("Expected Python record")
        key = identifier(row.get("id"))
        group = identifier(row.get("group_id", key))
        subset = row.get("split", split)
        if subset not in SPLITS or (split is not None and subset != split):
            raise ValueError("Conflicting dataset split")
        interface = row.get("interface", "function")
        if interface not in ("function", "stdio"):
            raise ValueError("Unknown interface")
        grants = permissions(allowed_uses)
        restrictions = permissions(row.get("allowed_uses", grants))
        effective = tuple(use for use in grants if use in restrictions)
        if any(use in effective for use in ("train", "export", "external_model")) and (
            not source.license.strip()
            or source.license.strip().lower() in ("unknown", "unspecified")
        ):
            raise ValueError("Record the approved license or permission before granting use")
        samples = _cases(row.get("samples", []), hidden=False)
        checks = _cases(row.get("checks", []), hidden=True)
        if {c.input for c in checks} & {c.input for c in samples}:
            raise ValueError("Checks must be disjoint from public samples")
        solution = _text(row.get("solution", ""))
        signature = _text(row.get("signature") or "") or None
        issues = set()
        if not solution.strip():
            issues.add("missing_solution")
        if not checks:
            issues.add("missing_checks")
        if not samples:
            issues.add("missing_samples")
        if interface == "function" and not signature:
            issues.add("missing_signature")
        return cls(
            key,
            _text(row.get("instruction"), required=True),
            source,
            group,
            subset,
            effective,
            solution,
            interface,
            signature,
            _text(row.get("starter", "")),
            samples,
            checks,
            tuple(sorted(issues)),
        )

    @property
    def ref(self):
        sha = digest(asdict(self))
        return ObjectRef("arena", "example", self.id, sha, sha)

    @property
    def prompt_digest(self):
        # Catch exact normalized copies even across providers and different source IDs.
        return digest(" ".join(unicodedata.normalize("NFKC", self.instruction).casefold().split()))

    @property
    def ready(self):
        return bool(self.checks and (self.interface == "stdio" or self.signature))

    def task(self):
        # No answer or grading material in the public task. Bind recorded runs
        # to their original provenance and use restrictions, including split.
        public = {
            "id": self.id,
            "kind": "algorithm",
            "instructions": self.instruction,
            "files": (("solution.py", self.starter),),
            "submit": ("solution.py",),
            "interface": self.interface,
            "signature": self.signature,
            "samples": self.samples,
        }
        version = digest(
            {
                **public,
                "samples": [asdict(c) for c in self.samples],
                "source": self.source.ref.to_dict(),
                "group": self.group_id,
                "split": self.split,
                "uses": self.allowed_uses,
            }
        )
        return Task(version=version, **public)

    def evaluator(self):
        if "evaluate" not in self.allowed_uses or not self.ready:
            raise ValueError("Independent evaluation unavailable or not authorized")
        return Evaluator(self.task(), cases=(*self.samples, *self.checks), version="algorithm-v1")
