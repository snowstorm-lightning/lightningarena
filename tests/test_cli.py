import json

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
