"""Keep the static catalog adapter independent of database and seed execution."""

import ast
import re
import subprocess
import sys

import pytest

from backend.scripts import arena_catalog, seed_data, seed_testcase_augmentation


def test_reading_the_catalog_does_not_initialize_the_platform():
    subprocess.run(
        [
            sys.executable,
            "-c",
            """
import sys
from backend.scripts.arena_catalog import rows
assert sum(1 for _ in rows()) == 108
assert set(sys.modules).isdisjoint({
    'backend.core.config', 'backend.core.database', 'backend.models', 'sqlalchemy', 'redis'
})
""",
        ],
        check=True,
    )


def test_difficulty_still_uses_the_same_public_enum_and_orm_type():
    from backend.core.difficulty import Difficulty
    from backend.models import Difficulty as ModelDifficulty
    from backend.models import Problem

    assert ModelDifficulty is Difficulty
    assert Problem.__table__.c.difficulty.type.enum_class is Difficulty
    assert all(
        isinstance(item["problem"]["difficulty"], Difficulty) for item in seed_data.PROBLEMS_DATA
    )


def test_both_views_are_distinct_and_grouped_without_running_solutions(monkeypatch):
    def unexpected(*_args):
        pytest.fail("Import must not generate answers or write the catalog")

    monkeypatch.setattr(seed_data, "seed_problems", unexpected)
    monkeypatch.setattr(seed_testcase_augmentation, "_expected_output", unexpected)
    functions = list(arena_catalog.rows())
    stdio = list(arena_catalog.rows("stdio"))
    assert len(functions) == len(stdio) == 108
    assert len({item["id"] for item in functions + stdio}) == 216
    assert len({item["group_id"] for item in functions + stdio}) == 108
    assert all(re.fullmatch("[a-z0-9_-]+", row["id"]) for row in functions + stdio)
    assert all(row["samples"] and row["checks"] for row in functions + stdio)
    for func, program in zip(functions, stdio, strict=True):
        assert func["source_id"] == program["source_id"] == func["id"]
        assert func["group_id"] == program["group_id"]
        assert func["interface"] == "function" and program["interface"] == "stdio"
        assert func["signature"] in func["starter"]
        assert program["signature"] is None and "stdin" in program["starter"]
        assert not func["issues"]
        assert program["issues"] == ["missing_solution"]
        assert not program["solution"]
        entry = ast.parse(func["starter"]).body[-1].name
        assert any(
            isinstance(node, ast.FunctionDef) and node.name == entry
            for node in ast.parse(func["solution"]).body
        )


def test_selected_views_do_not_disclose_or_regrade_public_samples(monkeypatch):
    def fixture(value, public=False):
        return {"input": value, "output": "0", "is_hidden": not public, "is_sample": public}

    # Synthetic source only. The platform promotes position 2 to public at seed time.
    item = {
        "problem": {
            "slug": "maximum-subarray",
            "title": "Fixture",
            "description": "Synthetic example",
            "mode": "both",
            "function_signature": "def max_sub_array(nums: list[int]) -> int",
        },
        "testcases": [
            fixture("[1,2]", public=True),
            fixture("[3]"),
            fixture("[1,2]"),
            fixture("[3]"),
            fixture("[4]"),
        ],
    }
    monkeypatch.setattr(arena_catalog, "PROBLEMS_DATA", [item])
    function = next(arena_catalog.rows())
    program = next(arena_catalog.rows("stdio"))
    assert function["samples"] == [{"input": "[1,2]", "output": "0"}]
    assert function["checks"] == [{"input": "[4]", "output": "0"}]
    assert program["samples"] == [{"input": "2\n1 2", "output": "0"}]
    assert program["checks"] == [{"input": "1\n4", "output": "0"}]

    item["testcases"][-1]["output"] = None
    incomplete = next(arena_catalog.rows())
    assert not incomplete["checks"]
    assert "missing_case_view" in incomplete["issues"]
    assert "missing_checks" in incomplete["issues"]
    item["problem"]["mode"] = "acm"
    unavailable = next(arena_catalog.rows())
    assert "missing_interface" in unavailable["issues"]
    assert not unavailable["solution"]
    assert not unavailable["samples"]


@pytest.mark.parametrize("mode", ["both", "acm", ""])
def test_legacy_modes_are_not_sdk_choices(mode):
    with pytest.raises(ValueError, match="function or stdio"):
        next(arena_catalog.rows(mode))
