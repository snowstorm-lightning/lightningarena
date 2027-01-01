"""All network calls use deterministic transports. No live hub or platform needed."""

import gzip
import hashlib
import json
import re
from dataclasses import replace

import httpx
import pytest

from lightningarena.data.sources import Source, SourceError, write_parquet


def _remote(tmp_path, handler, **options):
    return Source(
        "huggingface",
        "example/python",
        revision="abc123",
        file="train.jsonl",
        cache_dir=tmp_path,
        transport=httpx.MockTransport(handler),
        **options,
    )


@pytest.mark.parametrize("name", ["samples.json", "samples.jsonl", "samples.jsonl.gz"])
def test_local_formats_and_checksum(tmp_path, name):
    rows = [{"question": "实现加法"}, {"task": {"command": "opaque text"}}]
    lines = "\n".join(json.dumps(row, ensure_ascii=False) for row in rows)
    data = (json.dumps(rows) if name.endswith(".json") else lines).encode()
    if name.endswith(".gz"):
        data = gzip.compress(data)
    path = tmp_path / name
    path.write_bytes(data)
    source = Source("local", str(path), mode="offline", sha256=hashlib.sha256(data).hexdigest())
    assert list(source.rows()) == rows
    with pytest.raises(SourceError, match="checksum"):
        list(replace(source, sha256="0" * 64).rows())


@pytest.mark.parametrize(
    "payload", ['[{"a": 1}', '{"a": 1} {}', "[[],{}]", "[{},]", "[{}{}]", '{"a": NaN}', ""]
)
def test_reject_malformed_input_without_echoing_rows(tmp_path, payload):
    path = tmp_path / "rows.json"
    path.write_text(payload, encoding="utf-8")
    with pytest.raises(SourceError):
        list(Source("local", str(path)).rows())


def test_reject_local_symlink_and_loader(tmp_path):
    unsafe = tmp_path / "load.py"
    unsafe.write_text("raise AssertionError()")
    link = tmp_path / "train.jsonl"
    link.symlink_to(unsafe)
    for name in (unsafe, link):
        with pytest.raises(SourceError):
            list(Source("local", str(name)).rows())


@pytest.mark.parametrize(
    "options",
    [
        {"location": "a/../b"},
        {"location": "https://example.invalid/data"},
        {"file": "../hidden.jsonl"},
        {"file": "dir/%2e%2e/test.jsonl"},
        {"file": "/etc/shadow"},
        {"file": "train\\part.json"},
        {"revision": ""},
        {"revision": "rev?query"},
        {"subset": "a/../b"},
        {"split": "test[0:10]"},
        {"mode": "unknown"},
        {"provider": "unknown"},
        {"sha256": "abcd"},
        {"provider": "github-release", "file": "a/b.jsonl"},
        {"provider": "github", "file": ""},
    ],
)
def test_reject_unsafe_source_identifiers(tmp_path, options):
    with pytest.raises(SourceError):
        replace(_remote(tmp_path, None), **options)


@pytest.mark.parametrize(
    "provider, filename",
    [
        ("huggingface", "full/test-00000-of-00001.parquet"),
        ("modelscope", "sanitized/validation-00000-of-00001.parquet"),
        ("github", "benchmark/prompt.jsonl"),
        ("github-release", "Test.jsonl.gz"),
    ],
)
def test_declared_split_agrees_with_named_file_before_fetch(tmp_path, provider, filename):
    with pytest.raises(SourceError, match="split"):
        replace(_remote(tmp_path, None), provider=provider, file=filename, split="train")


@pytest.mark.parametrize(
    ("suffix", "prefix"),
    [("jsonl", b""), ("json", b"[")],
)
def test_stream_returns_first_row_before_next_bytes_and_closes(tmp_path, suffix, prefix):
    events = []

    class Body(httpx.SyncByteStream):
        def __iter__(self):
            text = '{"k":"题"}'.encode()
            yield prefix + text[:7]
            yield text[7:] + (b"," if prefix else b"\n")
            pytest.fail("prefetched next row")

        def close(self):
            events.append("closed")

    def respond(request):
        assert request.url.path == "/example/python/abc123/rows." + suffix
        assert request.url.host == "raw.githubusercontent.com"
        return httpx.Response(200, stream=Body())

    src = replace(
        _remote(tmp_path, respond, mode="stream"), provider="github", file="rows." + suffix
    )
    rows = src.rows()
    assert next(rows) == {"k": "题"}
    rows.close()
    assert events == ["closed"]
    assert not list(tmp_path.iterdir())


def test_cached_offline_and_revision_are_independent(tmp_path):
    requests = []

    def respond(request):
        requests.append(str(request.url))
        assert request.url.path.endswith("/releases/download/abc123/train.jsonl.gz")
        return httpx.Response(200, content=gzip.compress(b'{"ok":1}\n'))

    source = replace(_remote(tmp_path, respond), provider="github-release", file="train.jsonl.gz")
    with pytest.raises(SourceError, match="offline"):
        list(replace(source, mode="offline").rows())
    for mode in ("cached", "cached", "offline"):
        assert list(replace(source, mode=mode).rows()) == [{"ok": 1}]
    with pytest.raises(SourceError):
        list(replace(source, revision="def456", mode="offline").rows())
    content = next(tmp_path.rglob("content"))
    content.write_bytes(b"incomplete")
    with pytest.raises(SourceError, match="checksum"):
        list(source.rows())
    assert len(requests) == 1


@pytest.mark.parametrize("mode", ["bad_length", "bad_hash", "bad_redirect", "http_error"])
def test_failed_download_never_publishes(tmp_path, mode):
    def respond(request):
        assert request.url.host == "huggingface.co"
        if mode == "bad_redirect":
            return httpx.Response(302, headers={"Location": "https://invalid.test/data?private"})
        if mode == "bad_length":
            return httpx.Response(200, headers={"content-length": "10"}, content=b"{}")
        if mode == "http_error":
            return httpx.Response(404, content=b"private")
        return httpx.Response(200, content=b"{}")

    with pytest.raises(SourceError) as error:
        list(_remote(tmp_path, respond, sha256="0" * 64).rows())
    assert "private" not in str(error.value)
    assert not list(tmp_path.rglob("content"))


@pytest.mark.parametrize("provider", ["huggingface", "modelscope"])
def test_hub_discovery_filters_and_caches_chosen_shards(tmp_path, provider):
    names = [
        "subset/validation.jsonl",
        "other/train.jsonl",
        "subset/train-00001-of-00002.jsonl",
        "subset/train-00000-of-00002.jsonl",
        "subset/train_loader.py",
    ]
    calls = []

    def respond(request):
        url = request.url
        calls.append(url.path)
        if "/api/datasets/" in url.path:
            assert url.path == "/api/datasets/example/python/revision/abc123"
            return httpx.Response(200, json={"siblings": [{"rfilename": n} for n in names]})
        if url.path.endswith("/repo/tree"):
            assert url.params["Revision"] == "abc123"
            page = int(url.params["PageNumber"])
            entries = names[:2] if page == 1 else names[2:]
            tree = {"TotalCount": 5, "Files": [{"Path": n} for n in entries]}
            return httpx.Response(200, json={"Data": tree})
        assert url.path.startswith("/datasets/example/python/resolve/abc123/subset/train-")
        return httpx.Response(200, json={"file": url.path.rsplit("/", 1)[1]})

    source = replace(_remote(tmp_path, respond), provider=provider, file="", subset="subset")
    expected = [{"file": n.split("/")[1]} for n in sorted(names[2:4])]
    assert list(source.rows()) == expected
    assert list(replace(source, mode="offline").rows()) == expected
    assert len(calls) == (3 if provider == "huggingface" else 4)
    with pytest.raises(SourceError, match="unambiguous"):
        list(replace(source, split="unknown").rows())


@pytest.mark.parametrize(
    "names",
    [
        ["train-00000-of-00002.jsonl"],
        ["train-00001-of-00002.jsonl", "train-00002-of-00002.jsonl"],
        ["train.jsonl", "data/train.jsonl"],
        ["train-00000-of-00002.json", "train-00001-of-00002.parquet"],
    ],
)
def test_ambiguous_or_incomplete_shard_sets(tmp_path, names):
    def respond(request):
        assert request.url.path.startswith("/api/datasets")
        return httpx.Response(200, json={"siblings": [{"rfilename": n} for n in names]})

    with pytest.raises(SourceError):
        list(replace(_remote(tmp_path, respond), file="").rows())


def test_gzip_stream_can_also_read_cached_downloads(tmp_path):
    raw = b'{"row":1}\n{"row":2}'
    source = replace(
        _remote(tmp_path, lambda _: httpx.Response(200, content=gzip.compress(raw))),
        file="rows.jsonl.gz",
    )
    for mode in ("stream", "cached", "offline"):
        assert list(replace(source, mode=mode).rows()) == [{"row": 1}, {"row": 2}]


def test_parquet_writer_does_not_discard_extra_fields(tmp_path):
    pytest.importorskip("pyarrow")
    path = tmp_path / "new.parquet"
    rows = [{"a": 1}, {"a": 2, "b": 42}]
    with pytest.raises(SourceError):
        write_parquet(path, rows)
    assert not path.exists()


def test_parquet_roundtrip_cached_and_streamed(tmp_path):
    pytest.importorskip("pyarrow")
    sample = [{"key": str(index), "data": [index]} for index in range(600)]
    file = tmp_path / "samples.parquet"
    write_parquet(file, iter(sample))
    assert list(Source("local", str(file)).rows()) == sample
    with pytest.raises(FileExistsError):
        write_parquet(file, sample[:5])
    payload = file.read_bytes()
    ranges = []

    def respond(request):
        if "Range" not in request.headers:
            return httpx.Response(200, content=payload)
        header = request.headers["Range"]
        ranges.append(header)
        start, end = map(int, re.fullmatch(r"bytes=(\d+)-(\d+)", header).groups())
        return httpx.Response(
            206,
            content=payload[start : end + 1],
            headers={"Content-Range": f"bytes {start}-{end}/{len(payload)}"},
        )

    source = replace(_remote(tmp_path, respond), file="samples.parquet")
    assert list(source.rows()) == sample
    assert list(replace(source, mode="stream").rows()) == sample
    assert ranges[0] == "bytes=0-0"
    assert len(ranges) > 1


def test_remote_parquet_requires_range_support(tmp_path):
    response = _remote(tmp_path, lambda _: httpx.Response(200, content=b""), mode="stream")
    with pytest.raises(SourceError, match="Range"):
        list(replace(response, file="rows.parquet").rows())
