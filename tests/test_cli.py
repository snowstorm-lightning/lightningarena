import json
import os

import pytest

from lightningarena import __version__
from lightningarena.cli import main


def test_arena_version(capsys):
    with pytest.raises(SystemExit) as exit_info:
        main(["--version"])
    assert exit_info.value.code == 0
    assert capsys.readouterr().out.strip() == f"LightningArena {__version__}"


def test_benchmark_works_outside_checkout(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    assert main(["benchmark"]) == 0
    assert json.loads(capsys.readouterr().out)["failed"] == 0


@pytest.mark.parametrize("command, option", [("create-admin", "--username"), ("report", "--limit")])
def test_management_help_without_database(command, option, capsys):
    with pytest.raises(SystemExit) as exit_info:
        main([command, "--help"])
    assert exit_info.value.code == 0
    help_text = capsys.readouterr().out
    assert f"arena {command}" in help_text
    assert option in help_text


def test_task_list_and_errors(capsys):
    assert main(["tasks", "list"]) == 0
    assert {(item["id"], item["interface"]) for item in json.loads(capsys.readouterr().out)} == {
        ("two-sum", "function"),
        ("two-sum", "stdio"),
        ("stats", None),
    }
    for flags in (["--steps", "0"], ["--agent", "coding"], ["--interface", "function"]):
        with pytest.raises(SystemExit) as exc:
            main(["run", "stats", *flags])
        assert exc.value.code == 2


@pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")
def test_sync_async_cli_equivalent(tmp_path, capsys):
    import asyncio

    import lightningarena as arena

    task = arena.load_task("two-sum")
    options = {"private_dir": tmp_path / "private", "output": tmp_path / "runs"}
    sync = arena.run(task, arena.example_agent(task, "single"), **options)
    other = asyncio.run(arena.run_async(task, arena.example_agent(task, "single"), **options))
    assert sync.candidate == other.candidate and sync.evaluation == other.evaluation
    assert (
        main(
            [
                "run",
                "two-sum",
                "--agent",
                "single",
                "--private-dir",
                str(options["private_dir"]),
                "--output",
                str(options["output"]),
            ]
        )
        == 0
    )
    info = json.loads(capsys.readouterr().out)
    assert info["candidate_digest"] == sync.candidate.sha256
    assert info["reward"] == sync.reward == 1
    assert main(["replay", info["directory"]]) == 0
    assert json.loads(capsys.readouterr().out.splitlines()[-1])["kind"] == "end"
    assert main(["evaluate", info["directory"], "--private-dir", str(options["private_dir"])]) == 0
    assert json.loads(capsys.readouterr().out)["reward"] == 1
