import io
import tarfile
from unittest.mock import MagicMock

import pytest

from backend.core.config import settings
from backend.sandbox import executor as executor_module
from backend.sandbox.executor import SandboxExecutor, cleanup_judge_containers


@pytest.mark.parametrize("legacy_setting", [True, False])
def test_unavailable_docker_never_runs_on_host(monkeypatch, legacy_setting):
    monkeypatch.setattr(settings, "ALLOW_UNSAFE_LOCAL_EXECUTION", legacy_setting)
    monkeypatch.setattr(SandboxExecutor, "docker_client", property(lambda self: None))

    def reject_host_execution(*args, **kwargs):
        raise AssertionError("Docker failure must not run user code on the host")

    monkeypatch.setattr("subprocess.Popen", reject_host_execution)
    result = SandboxExecutor().execute("pass", "python", "")
    assert result["status"] == "se"


def test_judge_image_error_does_not_trigger_host_execution(monkeypatch):
    executor = SandboxExecutor()
    monkeypatch.setattr(settings, "ALLOW_UNSAFE_LOCAL_EXECUTION", False)
    monkeypatch.setattr(executor, "_use_docker", True)

    class FailedDockerClient:
        @property
        def containers(self):
            raise executor_module.docker.errors.DockerException("image unavailable")

    monkeypatch.setattr(executor, "_docker_client", FailedDockerClient())
    result = executor.execute("pass", "python", "")
    assert result["status"] == "se"
    assert "unsafe local execution is disabled" in result["error_message"]


def test_docker_execution_takes_precedence_with_json_line_input(monkeypatch):
    executor = SandboxExecutor()
    monkeypatch.setattr(settings, "ALLOW_UNSAFE_LOCAL_EXECUTION", False)
    monkeypatch.setattr(SandboxExecutor, "docker_client", property(lambda self: object()))

    def fake_execute_in_docker(*, code, language, input_data, time_limit, memory_limit):
        assert input_data == "[2,7,11,15]\n9"
        return {
            "status": "ac",
            "output": "[0,1]",
            "error_message": None,
            "execute_time": 1,
            "memory_used": 1,
        }

    monkeypatch.setattr(executor, "_execute_in_docker", fake_execute_in_docker)

    result = executor.execute(
        code="print('wrapped harness')",
        language="python",
        input_data="[2,7,11,15]\n9",
    )

    assert result["status"] == "ac"


def test_docker_execution_copies_code_and_input_by_archive(monkeypatch):
    client = MagicMock()
    container = client.containers.create.return_value
    container.exec_run.return_value = 0, b""
    stream = MagicMock()
    stream.__iter__.return_value = iter([b"ok\n"])
    upload = MagicMock()
    sock = upload.__enter__.return_value._sock
    sock.recv.return_value = b""
    client.api.exec_start.side_effect = [upload, stream]
    client.api.exec_inspect.return_value = {"ExitCode": 0}
    monkeypatch.setattr(SandboxExecutor, "docker_client", property(lambda self: client))
    monkeypatch.setenv("ARENA_JUDGE_SUBMISSION_ID", "s1")
    monkeypatch.setenv("ARENA_JUDGE_MESSAGE_ID", "1-0")
    result = SandboxExecutor().execute("print(input())", "python", "hello")
    assert result["status"] == "ac"
    assert result["output"] == "ok\n"
    assert result["memory_used"] is None
    with tarfile.open(fileobj=io.BytesIO(sock.sendall.call_args.args[0])) as archive:
        assert set(archive.getnames()) == {"solution.py", "input.txt"}
        assert archive.extractfile("input.txt").read() == b"hello"
    args = client.containers.create.call_args.kwargs
    assert "volumes" not in args
    assert list(args["tmpfs"]) == ["/tmp"]
    assert args["read_only"] and args["network_disabled"]
    assert args["network_mode"] == "none"
    assert args["user"] == "nobody"
    assert args["cap_drop"] == ["ALL"]
    assert "no-new-privileges" in args["security_opt"]
    assert args["pids_limit"] == 128
    assert args["cpu_quota"] == args["cpu_period"]
    assert args["labels"] == {
        "lightningarena.judge": "true",
        "lightningarena.submission_id": "s1",
        "lightningarena.message_id": "1-0",
    }
    assert "< input.txt" in client.api.exec_create.call_args.args[1][-1]
    container.remove.assert_called_once_with(force=True)


def test_cleanup_judge_containers_removes_only_matching_task(monkeypatch):
    removed = []

    class FakeContainer:
        id = "container-1"

        def remove(self, force):
            removed.append(force)

    class FakeContainers:
        def list(self, all, filters):
            assert all is True
            assert filters == {
                "label": [
                    "lightningarena.judge=true",
                    "lightningarena.submission_id=s1",
                    "lightningarena.message_id=1-0",
                ]
            }
            return [FakeContainer()]

    class FakeDockerClient:
        containers = FakeContainers()

        def close(self):
            return None

    monkeypatch.setattr(executor_module, "get_docker_client", lambda: FakeDockerClient())

    count = cleanup_judge_containers("s1", "1-0")

    assert count == 1
    assert removed == [True]
