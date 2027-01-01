"""Read-only catalog adapter. Rows include private checks for trusted ingestion only."""

from collections.abc import Iterator

from backend.scripts.seed_data import PROBLEMS_DATA
from backend.scripts.seed_official_solutions import official_solution_for_slug
from backend.scripts.seed_testcase_augmentation import (
    function_case_io_metadata,
    public_minimum_for_slug,
)


def _case_view(slug: str, case: dict, mode: str) -> dict[str, str] | None:
    # Only transform already recorded I/O. Omitting the expected output would ask
    # the legacy seed generator to execute a reference solution on the host.
    if not isinstance(case.get("input"), str) or not isinstance(case.get("output"), str):
        return None
    metadata = function_case_io_metadata(slug, case["input"], case["output"])
    view = (metadata or {}).get(mode)
    if not view or not all(isinstance(view.get(key), str) for key in ("input", "output")):
        return None
    return {"input": view["input"], "output": view["output"]}


def _cases(item: dict, mode: str, issues: list[str]) -> tuple[list[dict], list[dict]]:
    slug = item["problem"]["slug"]
    boundary = public_minimum_for_slug(slug)
    public_inputs = set()
    samples, checks = [], []
    for index, case in enumerate(item["testcases"]):
        view = _case_view(slug, case, mode)
        if view is None:
            # An incomplete set should never earn a verified status.
            issues.append("missing_case_view")
            return [], []
        # The platform normalizes visibility by position. Use only cases on
        # which the source flags and the platform agree, in either direction.
        if index < boundary:
            public_inputs.add(view["input"])
            if case.get("is_sample") is True and case.get("is_hidden") is False:
                samples.append(view)
        elif (
            case.get("is_hidden") is True
            and case.get("is_sample") is False
            and view["input"] not in public_inputs
        ):
            checks.append(view)
    return samples, checks


def rows(interface: str = "function") -> Iterator[dict]:
    """Yield the packaged Python seed snapshot without initializing platform services."""
    if interface not in ("function", "stdio"):
        raise ValueError("Expected function or stdio")
    function = interface == "function"
    mode = "function" if function else "acm"
    for item in PROBLEMS_DATA:
        problem = item["problem"]
        slug = problem["slug"]
        issues = []
        signature = problem.get("function_signature") if function else None
        solution = ""
        starter = ""
        if problem.get("mode") not in (mode, "both") or (function and not signature):
            issues.append("missing_interface")
            samples, checks = [], []
        else:
            samples, checks = _cases(item, mode, issues)
            if function:
                starter = f"from __future__ import annotations\n\n{signature}:\n    pass\n"
                if reference := official_solution_for_slug(slug):
                    solution = reference.code
            else:
                starter = "import sys\n\ndata = sys.stdin.read()\n"
        if not samples:
            issues.append("missing_samples")
        if not checks:
            issues.append("missing_checks")
        if not solution:
            issues.append("missing_solution")
        yield {
            "id": slug if function else f"{slug}-stdio",
            "source_id": slug,
            "group_id": f"oj-{slug}",
            "instruction": f"{problem['title']}\n\n{problem['description']}",
            "interface": interface,
            "signature": signature,
            "starter": starter,
            "solution": solution,
            "samples": samples,
            "checks": checks,
            "issues": issues,
        }
