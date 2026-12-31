import os

import pytest

from lightningarena.evaluation.algorithm import AlgorithmTask, Case, judge, judge_cases
from lightningarena.runtime.docker import DockerSession


def test_public_failure_short_circuits_full_only():
    cases = (Case("", "1", score=4), Case("", "0", score=6))
    for full, expected in [(True, 0), (False, 6)]:
        result = judge_cases(cases, lambda _: {"status": "ac", "output": "0"}, full=full)
        assert result["result"] == "wa"
        assert result["score"] == expected
        assert result["memory_used"] is None


def test_hidden_failure_redaction_and_system_failure_precedence():
    cases = (Case("", "", True),) * 2
    statuses = iter(["re", "se"])
    records = []

    def execute(_):
        return {"status": next(statuses), "output": "sentinel", "error_message": "sentinel"}

    result = judge_cases(cases, execute, on_case=lambda i, c, r: records.append(r))
    assert result["result"] == "se"
    assert "sentinel" not in repr((records, result))


def test_invalid_interface_is_rejected_before_docker():
    with pytest.raises(ValueError, match="stdio"):
        judge(AlgorithmTask("example", "both", (Case("", ""),)), "")


@pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")
def test_sdk_docker_limits():
    import docker

    client = docker.from_env()
    try:
        with DockerSession(client, output_limit=1024) as session:
            session.container.reload()
            attrs = session.container.attrs
            host = attrs["HostConfig"]
            assert host["NetworkMode"] == "none"
            assert host["CapDrop"] == ["ALL"]
            assert host["ReadonlyRootfs"] and not host["Privileged"]
            assert host["PidsLimit"] == 128
            assert host["Memory"] == 256 * 1024**2
            assert host["CpuQuota"] == host["CpuPeriod"] == 100000
            assert attrs["Config"]["User"] == "nobody"
            assert not host["Binds"]
            assert "no-new-privileges" in str(host["SecurityOpt"])
            process = session.run(["python", "-c", "print('x' * 8192)"], 1000)
            assert process.truncated and len(process.output) == 1024
    finally:
        client.close()
    case = Case("", "1", is_hidden=True)
    task = AlgorithmTask("constant", "stdio", (case,), time_ms=500)
    assert judge(task, "print(1)")["result"] == "ac"
    assert judge(task, "print(2)")["result"] == "wa"
    assert judge(task, "raise ValueError")["result"] == "re"
    assert judge(task, "import time; time.sleep(2)")["result"] == "tle"
