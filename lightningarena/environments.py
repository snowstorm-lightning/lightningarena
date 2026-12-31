"""One serial episode. Only accepted finish makes an immutable candidate eligible."""

import asyncio
import time
import uuid

from lightningarena.core import Action, Budget, InfrastructureError, Observation, StepResult
from lightningarena.evaluation.algorithm import outputs_match
from lightningarena.evaluation.function_mode import wrap_function_submission
from lightningarena.runtime.async_docker import Runtime
from lightningarena.runtime.docker import execute_program
from lightningarena.tools import check_action
from lightningarena.workspaces import Workspace, freeze


def run_public(session, files, argv, timeout):
    directory = f"/tmp/episode-{uuid.uuid4().hex}"
    session.populate({path: data.encode() for path, data in files.items()}, workdir=directory)
    result = session.run(list(argv), timeout, workdir=directory)
    if result.timed_out:
        return False, "Test timeout", True
    if result.truncated:
        return False, "Test output exceeded limit", True
    return result.exit_code == 0, result.output.replace(directory, "<workspace>"), False


class Environment:
    def __init__(self, task, budget=Budget(), *, runtime=None):
        self.task = task
        self.budget = budget
        self.runtime = runtime or Runtime()
        self.workspace = Workspace(task)
        self.steps = self.tests = 0
        self.state = "new"
        self.candidate = None
        self.lock = asyncio.Lock()
        self.deadline = None

    def _observation(self, ok, text, offset=0):
        limit = self.budget.output_chars
        clipped = len(text) > limit
        if clipped:
            text = text[:limit] + f"\n[truncated, next character offset {offset+limit}]"
        return Observation(
            ok,
            text,
            self.workspace.version,
            {
                "steps": self.budget.steps - self.steps,
                "tests": self.budget.tests - self.tests,
            },
            clipped,
        )

    async def reset(self):
        async with self.lock:
            if self.state != "new":
                raise RuntimeError("One environment per episode")
            self.deadline = time.monotonic() + self.budget.seconds
            try:
                async with asyncio.timeout(self.budget.seconds):
                    await self.runtime.connect()
                    if self.task.kind == "repository":
                        await self.runtime.start()
                self.state = "active"
                return self._observation(True, self.task.instructions)
            except BaseException:
                await self.close()
                raise

    async def _test(self, action):
        if action.type == "run_tests":
            if action.args:
                raise ValueError("run_tests takes no arguments")
            name = "test"
        else:
            if set(action.args) != {"name"} or action.args["name"] not in dict(self.task.commands):
                raise ValueError("Command not authorized")
            name = action.args["name"]
        self.tests += 1
        files = self.workspace.files
        if self.task.kind == "repository":
            argv = dict(self.task.commands)[name]
            ok, text, restart = await self.runtime.call(
                run_public, files, argv, self.budget.command_ms
            )
            if restart:
                await self.runtime.stop()
                await self.runtime.start()
            return self._observation(ok, text)
        code = files["solution.py"]
        if self.task.interface == "function":
            code = wrap_function_submission(code, "python", self.task.id, self.task.signature)
        lines, passed = [], True
        for case in self.task.samples:
            result = await self.runtime.once(
                execute_program, code, "python", case.input, self.budget.command_ms
            )
            status = result["status"]
            actual = result["output"].strip()
            if status == "ac" and not outputs_match(actual, case.output.strip()):
                status = "wa"
            passed &= status == "ac"
            lines.append(f"{status}: input={case.input!r} expected={case.output!r} got={actual!r}")
        return self._observation(passed, "\n".join(lines))

    def _truncate(self, reason):
        self.state = "truncated"
        return StepResult(self._observation(False, reason), truncated=True, reason=reason)

    async def step(self, action: Action):
        async with self.lock:
            if self.state != "active":
                raise RuntimeError("Episode is not active")
            remaining = self.deadline - time.monotonic()
            if remaining <= 0:
                return self._truncate("seconds")
            if self.steps >= self.budget.steps:
                return self._truncate("steps")
            self.steps += 1
            try:
                check_action(action, self.task.tools)
                if action.type == "finish":
                    if action.args or (
                        self.task.interface and "solution.py" not in self.workspace.files
                    ):
                        raise ValueError("Invalid submission")
                    self.state = "finished"
                    return StepResult(
                        self._observation(True, "Submitted"), True, False, "agent_finished"
                    )
                if action.type in {"run_tests", "run_command"}:
                    if self.tests >= self.budget.tests:
                        return self._truncate("tests")
                    async with asyncio.timeout(remaining):
                        observation = await self._test(action)
                else:
                    text = self.workspace.tool(action.type, **action.args)
                    observation = self._observation(True, text, action.args.get("offset", 0))
            except TimeoutError:
                return self._truncate("seconds")
            except (KeyError, TypeError, ValueError) as exc:
                observation = self._observation(
                    False, str(exc) if type(exc) is ValueError else "Invalid arguments or file"
                )
            except (InfrastructureError, asyncio.CancelledError):
                self.state = "aborted"
                raise
            if self.steps == self.budget.steps:
                self.state = "truncated"
                return StepResult(observation, truncated=True, reason="steps")
            return StepResult(observation)

    async def freeze(self):
        async with self.lock:
            if self.candidate is not None:
                return self.candidate
            if self.state != "finished":
                raise RuntimeError("Submission required")
            await self.runtime.stop()
            self.candidate = freeze(self.task, self.workspace.files)
            self.state = "frozen"
            return self.candidate

    async def close(self):
        self.state = "closed"
        await self.runtime.close()
