import json
import os
from argparse import ArgumentParser
from dataclasses import asdict, replace

import httpx
import pytest

import lightningarena.data.measure as runner
from lightningarena.core import canonical
from lightningarena.data.dataset import ingest, publish
from lightningarena.data.lineage import ObjectRef
from lightningarena.data.records import Example, RawRecord
from lightningarena.evaluation.algorithm import Case
from lightningarena.runtime.async_docker import Runtime


class Release:
    ref = ObjectRef("arena", "dataset", "example", "1", "a" * 64)

    def __init__(self, *items):
        self.items = items

    def examples(self):
        yield from self.items


@pytest.fixture
def example():
    return Example(
        id="demo",
        instruction="Print ok",
        interface="stdio",
        source=RawRecord("local", "example", "1", "item", "1" * 64, "fixture"),
        split="test",
        group_id="demo",
        allowed_uses=("evaluate",),
        solution="private solution",
        checks=(Case("private input", "ok", is_hidden=True),),
    )


@pytest.fixture
def stub_runtime(monkeypatch):
    async def connect(self):
        self.image = "sha256:" + "1" * 64
        return self.image

    async def once(self, function, code, *args):
        await connect(self)
        return {"status": "ac", "output": "ok" if code == "print('ok')" else "bad"}

    monkeypatch.setattr(Runtime, "connect", connect)
    monkeypatch.setattr(Runtime, "once", once)


def answers(tmp_path, code="print('ok')"):
    path = tmp_path / "mock.jsonl"
    path.write_text(canonical({"origin": "mock", "id": "demo", "code": code}) + "\n")
    return path


async def test_measure_requires_permission_before_requests(tmp_path, example):
    blocked = replace(example, id="blocked", allowed_uses=())
    target = tmp_path / "run"
    with pytest.raises(ValueError, match="evaluation permission"):
        await runner.measure(
            Release(example, blocked), answers=answers(tmp_path), output=target, split="test"
        )
    approved = replace(example, allowed_uses=("evaluate", "external_model"))
    with pytest.raises(ValueError, match="external_model"):
        await runner.measure(
            Release(approved, example),
            base_url="https://example.invalid/",
            model="any",
            output=target,
            split="test",
        )
    with pytest.raises(ValueError, match="No independently"):
        await runner.measure(
            Release(example), answers=answers(tmp_path), output=target, split="validation"
        )
    assert not target.exists()


async def test_mock_cannot_be_mislabelled_or_incomplete(tmp_path, example):
    path = answers(tmp_path)
    release = Release(example)
    opts = {"answers": path, "split": "test", "output": tmp_path / "results"}
    with pytest.raises(ValueError, match="Choose"):
        await runner.measure(release, model="actual", **opts)
    with pytest.raises(ValueError, match="exactly one"):
        await runner.measure(Release(example, replace(example, id="other")), **opts)
    path.write_text(path.read_text() * 2)
    with pytest.raises(ValueError, match="line 2"):
        await runner.measure(release, **opts)
    path.write_text(canonical({"origin": "real", "id": "demo", "code": "print(1)"}))
    with pytest.raises(ValueError, match="line 1"):
        await runner.measure(release, **opts)


async def test_measure_compares_only_matching_conditions(tmp_path, example, stub_runtime):
    release = Release(
        example,
        replace(example, id="no-checks", checks=()),
        replace(example, id="train", split="train", allowed_uses=()),
    )

    async def run(name, code, **kwargs):
        await runner.measure(
            release, split="test", output=tmp_path / name, answers=answers(tmp_path, code), **kwargs
        )
        return tmp_path / name / "report.json"

    a = await run("before", "print('bad')")
    b = await run("after", "print('ok')")
    c = await run("truncated", "")
    d = await run("other-budget", "print('ok')", max_tokens=2048)
    report = json.loads(a.read_text())
    assert report["controls"]["skipped_uncheckable"] == ["no-checks"]
    assert report["overall"]["failures"] == {"candidate": 1}
    assert report["overall"]["usage_missing_ratio"] == 1.0
    assert report["overall"]["tokens"] is None
    assert "print(" not in a.read_text()
    assert all("private" not in f.read_text() for f in a.parent.rglob("*") if f.is_file())

    comparison = runner.compare(a, b)
    assert comparison["origin"] == "mock"
    assert comparison["success_per_attempt_delta"] == 1
    assert comparison["gained"] == ["demo"]
    assert runner.compare(b, a)["lost"] == ["demo"]
    unknown = runner.compare(c, b)
    assert unknown["ungraded_pair"] == ["demo"]
    assert unknown["before"]["coverage"] == 0
    assert unknown["before"]["success_per_valid"] is None
    assert not unknown["gained"]
    with pytest.raises(FileExistsError):
        await run("before", "print('ok')")
    with pytest.raises(ValueError, match="matching"):
        runner.compare(a, d)
    with pytest.raises(ValueError, match="itself"):
        runner.compare(b, b)
    report["overall"]["successes"] = 1
    a.write_text(canonical(report))
    with pytest.raises(ValueError, match="modified"):
        runner.compare(a, b)


async def test_provider_requests_are_public_and_distinct_from_mock(
    tmp_path, example, monkeypatch, stub_runtime
):
    def reply(request):
        assert "private" not in request.content.decode()
        assert request.headers["authorization"] == "Bearer example-credential"
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": "print('ok')"}}],
                "model": "endpoint-v1",
                "usage": {"total_tokens": 42},
            },
        )

    monkeypatch.setenv("ARENA_MODEL_API_KEY", "example-credential")
    factory = runner.OpenAICompatibleClient
    monkeypatch.setattr(
        runner,
        "OpenAICompatibleClient",
        lambda *args, **kw: factory(*args, transport=httpx.MockTransport(reply), **kw),
    )
    release = Release(replace(example, allowed_uses=("evaluate", "external_model")))
    report = await runner.measure(
        release,
        base_url="https://example.invalid/v1",
        model="endpoint-v1",
        output=tmp_path / "endpoint",
        split="test",
    )
    assert report["controls"]["origin"] == "openai_compatible"
    assert report["overall"]["tokens"] == 42
    assert "example-credential" not in canonical(report)
    await runner.measure(release, answers=answers(tmp_path), split="test", output=tmp_path / "mock")
    with pytest.raises(ValueError, match="matching"):
        runner.compare(tmp_path / "endpoint/report.json", tmp_path / "mock/report.json")


def test_measure_command_registration():
    parser = ArgumentParser()
    runner.add_parser(parser.add_subparsers())
    arg = parser.parse_args("measure here --answers replies --output new --split test".split())
    assert arg.handler == runner._measure_cli and arg.agent == "code"
    assert parser.parse_args("compare a b".split()).handler == runner._compare_cli


async def test_multiturn_answer_sequence_and_release(tmp_path, example, stub_runtime):
    draft = ingest("example", [asdict(example)], root=tmp_path, allowed_uses=["evaluate"])
    release = await publish("example", "1", [draft], root=tmp_path)
    path = tmp_path / "conversation.jsonl"
    path.write_text(
        canonical(
            {
                "id": example.id,
                "responses": [
                    {
                        "action": {
                            "type": "write_file",
                            "path": "solution.py",
                            "text": "print('ok')",
                        }
                    },
                    {"action": {"type": "finish"}},
                ],
            }
        )
    )
    opts = {"split": "test", "answers": path, "output": tmp_path / "coding"}
    with pytest.raises(ValueError, match="published"):
        await runner.measure(draft, **opts)
    with pytest.raises(ValueError, match="mock answer"):
        await runner.measure(release, **opts)
    report = await runner.measure(release, agent="coding", **opts)
    assert report["overall"]["calls"] == 2 and report["overall"]["valid"] == 1
    assert report["overall"]["successes"] == 1
    assert report["controls"]["dataset"] == release.ref.to_dict()


@pytest.mark.skipif(os.getenv("ARENA_TEST_DOCKER") != "1", reason="needs Docker")
async def test_real_docker_measure(tmp_path, example):
    draft = ingest("example", [asdict(example)], root=tmp_path, allowed_uses=["evaluate"])
    release = await publish("example", "1", [draft], root=tmp_path)
    for name, code in (("before", "print('bad')"), ("after", "print('ok')")):
        await runner.measure(
            release, split="test", output=tmp_path / name, answers=answers(tmp_path, code)
        )
    comparison = runner.compare(tmp_path / "before/report.json", tmp_path / "after/report.json")
    assert comparison["before"]["verdicts"] == {"wa": 1}
    assert comparison["after"]["verdicts"] == {"ac": 1}
    assert comparison["gained"] == ["demo"]
