import asyncio
import os
import shutil
from dataclasses import replace

import pytest

from lightningarena.core import Action, Budget, InvalidCandidateError, InvalidTaskError
from lightningarena.environments import Environment
from lightningarena.evaluation.independent import Evaluator
from lightningarena.tasks import EXAMPLES, load_task
from lightningarena.workspaces import Workspace, apply_patch, diff, freeze

docker_test = pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")


def test_tree_and_private_boundary(tmp_path):
    task = load_task("stats")
    files = dict(task.files)
    files["test_stats.py"] = "raise SystemExit"
    files["src/helper.py"] = "x = 1"
    candidate = freeze(task, files)
    assert candidate.changed == ("src/helper.py",)
    assert candidate.restore(task)["test_stats.py"] == dict(task.files)["test_stats.py"]
    for bad in (replace(candidate, sha256="bad"), replace(candidate, patch=None)):
        with pytest.raises(InvalidCandidateError):
            bad.restore(task)
    with pytest.raises(InvalidCandidateError):
        candidate.restore(replace(task, version="2"))
    root = tmp_path / "stats"
    shutil.copytree(EXAMPLES / "stats", root)
    impl = root / "workspace/src/stats.py"
    impl.write_text("changed")
    with pytest.raises(InvalidTaskError):
        load_task(root)
    impl.unlink()
    impl.symlink_to(EXAMPLES / "stats/workspace/src/stats.py")
    with pytest.raises(InvalidTaskError):
        load_task(root)


@pytest.mark.parametrize(
    "path", ["/tmp/out", "../outside", "src/../outside", ".git/config", "src/a/b.py", "other.py"]
)
def test_invalid_write_never_changes_files(path):
    ws = Workspace(load_task("stats"))
    before = ws.version
    with pytest.raises(ValueError):
        ws.tool("write_file", path=path, text="a")
    with pytest.raises(ValueError):
        ws.tool("apply_patch", patch=f"--- /dev/null\n+++ b/{path}\n@@ -0,0 +1 @@\n+test\n")
    assert ws.version == before


def test_patch_round_trip_and_stale_context():
    base = {"src/a.py": "A\nB\nC", "src/gone.py": "gone\n"}
    final = {"src/a.py": "A\nD\nC\n", "src/b.py": "B", "src/empty.py": ""}
    patch = diff(base, final)
    assert apply_patch(base, patch, lambda _: True) == final
    with pytest.raises(ValueError):
        apply_patch(final, patch, lambda _: True)


@docker_test
@pytest.mark.parametrize("interface", ["function", "stdio"])
async def test_environment_algorithm_submission(interface, tmp_path):
    task = load_task("two-sum", interface)
    env = Environment(task)
    try:
        await env.reset()
        with pytest.raises(RuntimeError):
            await env.freeze()
        wrong = (
            "def two_sum(nums,target): return [0,1]"
            if interface == "function"
            else "print('[0,1]')"
        )
        await env.step(Action("write_file", {"path": "solution.py", "text": wrong}))
        assert not (await env.step(Action("run_tests"))).observation.ok
        answer = (
            "next([i,j] for j,b in enumerate(nums) for i,a in enumerate(nums[:j]) if a+b == target)"
        )
        code = (
            "def two_sum(nums, target): return " + answer
            if interface == "function"
            else dict(task.files)["solution.py"] + "print(" + answer + ")"
        )
        await env.step(Action("write_file", {"path": "solution.py", "text": code}))
        assert (await env.step(Action("run_tests"))).observation.ok
        assert (await env.step(Action("finish"))).terminated
        with pytest.raises(RuntimeError):
            await env.step(Action("run_tests"))
        candidate = await env.freeze()
        assert candidate is await env.freeze()
    finally:
        await env.close()
    ev = Evaluator(task, private_dir=tmp_path)
    assert (await ev.evaluate(candidate)).reward == 1
    assert set(env.runtime.ids).isdisjoint(ev.runtime.ids)


@docker_test
async def test_stats_repair_and_clean_evaluation(tmp_path):
    task = load_task("stats")
    env = Environment(task)
    ev = Evaluator(task, private_dir=tmp_path)
    try:
        await env.reset()
        assert not (await env.step(Action("run_command", {"name": "other"}))).observation.ok
        assert not (await env.step(Action("run_tests"))).observation.ok
        assert (await ev.evaluate(freeze(task, env.workspace.files))).reward == 0
        path = "src/stats.py"
        partial = {**env.workspace.files, path: "def mean(values):\n    return 0.0\n"}
        patch = diff(env.workspace.files, partial)
        assert (await env.step(Action("apply_patch", {"patch": patch}))).observation.ok
        assert not (await env.step(Action("run_command", {"name": "test"}))).observation.ok
        await env.step(Action("write_file", {"path": "test_stats.py", "text": ""}))
        assert (await env.step(Action("run_tests"))).observation.ok
        assert (await ev.evaluate(freeze(task, env.workspace.files))).verdict == "wa"
        await env.step(
            Action(
                "edit_file",
                {"path": path, "old": "0.0", "new": "sum(values)/len(values) if values else 0.0"},
            )
        )
        await env.step(Action("finish"))
        container = env.runtime.session.container
        container.exec_run(["sleep", "20"], detach=True)
        candidate = await env.freeze()
        assert env.runtime.session is None
        env.workspace.files[path] = "raise SystemExit"
        assert len(env.runtime.ids) == 1
        assert (await ev.evaluate(candidate)).reward == 1
        assert set(env.runtime.ids).isdisjoint(ev.runtime.ids)
    finally:
        await env.close()
        await env.close()


@docker_test
async def test_cancel_and_budget_close():
    task = load_task("stats")
    env = Environment(task, Budget(steps=2, command_ms=12000))
    try:
        await env.reset()
        await env.step(
            Action("write_file", {"path": "test_stats.py", "text": "import time; time.sleep(10)"})
        )
        step = asyncio.create_task(env.step(Action("run_tests")))
        await asyncio.sleep(0.7)
        step.cancel()
        with pytest.raises(asyncio.CancelledError):
            await asyncio.wait_for(step, timeout=4)
        assert env.runtime.session is None
    finally:
        await env.close()

    env = Environment(task, Budget(steps=1))
    try:
        await env.reset()
        assert (await env.step(Action("list_files"))).truncated
        with pytest.raises(RuntimeError):
            await env.freeze()
    finally:
        await env.close()
