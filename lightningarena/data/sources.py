"""Public, revision-qualified dataset files with optional verified local caching."""

import hashlib
import io
import json
import os
import re
import tempfile
import zlib
from collections.abc import Iterator
from contextlib import closing
from dataclasses import KW_ONLY, dataclass, field
from pathlib import Path
from urllib.parse import urlencode

import httpx

from .source_formats import SourceError, read_gzip, read_json, read_parquet, write_parquet

__all__ = ["Source", "SourceError", "write_parquet"]

_DOMAINS = {
    "huggingface": ("huggingface.co", "hf.co"),
    "modelscope": ("modelscope.cn", "modelscope.com"),
    "github": ("raw.githubusercontent.com",),
    "github-release": ("github.com", "githubusercontent.com"),
}
_NAME = re.compile(r"[\w-][\w.-]{0,199}", re.ASCII)
_SHA = re.compile(r"[0-9a-f]{64}")
_EXTENSIONS = {".jsonl", ".json", ".parquet", ".jsonl.gz"}
_NAMED_SPLIT = re.compile(
    r"(train|validation|test|demo|prompt|regression)(?:-\d+-of-\d+)?\.(?:jsonl(?:\.gz)?|json|parquet)",
    re.IGNORECASE,
)
_META_BYTES = 16 * 1024 * 1024


def _relative(name: str):
    if not all(_NAME.fullmatch(part) for part in name.split("/")):
        raise SourceError("Invalid dataset path")


def _check(file: Path, expected: str):
    if not _SHA.fullmatch(expected) or file.is_symlink() or not file.is_file():
        raise SourceError("Invalid cache entry")
    with file.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
            raise SourceError("Dataset checksum mismatch")


def _fetch(client, url, *, max_bytes=None):
    with client.stream("GET", url) as response:
        if response.status_code != 200:
            raise SourceError(f"Dataset download returned HTTP {response.status_code}")
        total = 0
        for chunk in response.iter_bytes():
            total += len(chunk)
            if max_bytes and total > max_bytes:
                raise SourceError("Dataset metadata too large, specify a file")
            yield chunk
        if response.headers.get("Content-Encoding", "identity") == "identity" and total != int(
            response.headers.get("Content-Length", total)
        ):
            raise SourceError("Incomplete dataset download")


def _text_rows(chunks, suffix):
    if suffix == ".jsonl.gz":
        yield from read_gzip(chunks)
    else:
        yield from read_json(chunks, lines=suffix == ".jsonl")


class _Ranges(io.RawIOBase):
    """Seekable file for PyArrow. Never accept a full response to a range request."""

    def __init__(self, client, url):
        self.client = client
        self.url = url
        self.position = 0
        self.length = self.etag = None
        self._part(0, 0)

    def _part(self, start, end):
        with self.client.stream("GET", self.url, headers={"Range": f"bytes={start}-{end}"}) as r:
            span = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", r.headers.get("Content-Range", ""))
            if (
                r.status_code != 206
                or not span
                or tuple(map(int, span.groups()[:2])) != (start, end)
            ):
                raise SourceError("Parquet streaming needs HTTP Range support. Use cached mode")
            size = int(span[3])
            etag = r.headers.get("ETag")
            if self.length is not None and (self.length, self.etag) != (size, etag):
                raise SourceError("Remote Parquet file changed during reading")
            self.length, self.etag = size, etag
            data = bytearray()
            for chunk in r.iter_bytes():
                data.extend(chunk)
                if len(data) > end - start + 1:
                    raise SourceError("Oversized Parquet range")
            if len(data) != end - start + 1:
                raise SourceError("Incomplete Parquet range")
            return bytes(data)

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.position

    def seek(self, offset, whence=os.SEEK_SET):
        pos = (0, self.position, self.length)[whence] + offset
        if pos < 0:
            raise SourceError("Invalid Parquet offset")
        self.position = pos
        return pos

    def read(self, size=-1):
        remaining = self.length - self.position
        count = remaining if size < 0 else min(remaining, size)
        if count <= 0:
            return b""
        chunk = self._part(self.position, self.position + count - 1)
        self.position += count
        return chunk


@dataclass(frozen=True)
class Source:
    """Read local files or a public hub repository without executing loader scripts."""

    provider: str
    location: str
    _: KW_ONLY
    revision: str = ""
    subset: str = ""
    split: str = "train"
    mode: str = "cached"
    cache_dir: Path | None = None
    file: str = ""
    sha256: str = ""
    transport: httpx.BaseTransport | None = field(default=None, repr=False, compare=False)

    def __post_init__(self):
        if self.mode not in {"cached", "offline", "stream"}:
            raise SourceError("Unknown source mode")
        if self.sha256 and not _SHA.fullmatch(self.sha256):
            raise SourceError("Invalid SHA-256 digest")
        if self.provider == "local":
            if self.file:
                raise SourceError("Pass a local file as location")
            return
        if self.provider not in _DOMAINS:
            raise SourceError("Unsupported dataset provider")
        _relative(self.location)
        if self.location.count("/") != 1 or not _NAME.fullmatch(self.revision):
            raise SourceError("Specify owner/repository and an explicit revision")
        if self.subset:
            _relative(self.subset)
        if not _NAME.fullmatch(self.split):
            raise SourceError("Invalid split")
        if self.file:
            _relative(self.file)
            declared = _NAMED_SPLIT.fullmatch(Path(self.file).name)
            if declared and declared[1].lower() != self.split.lower():
                raise SourceError("Filename conflicts with the declared dataset split")
        elif self.provider.startswith("github"):
            raise SourceError("Specify a GitHub file or release asset")
        if self.provider == "github-release" and "/" in self.file:
            raise SourceError("A release asset must be a filename")
        if self.mode == "stream" and self.sha256:
            raise SourceError("Use cached or offline mode to verify the digest before reading")

    def _allow_request(self, request):
        url = request.url
        allowed = any(
            url.host == host or url.host.endswith("." + host) for host in _DOMAINS[self.provider]
        )
        if url.scheme != "https" or url.port or url.userinfo or not allowed:
            raise SourceError("Untrusted dataset redirect")

    def _url(self, name):
        path = f"{self.location}/resolve/{self.revision}/{name}"
        if self.provider == "huggingface":
            return f"https://huggingface.co/datasets/{path}"
        if self.provider == "modelscope":
            return f"https://modelscope.cn/datasets/{path}"
        if self.provider == "github":
            return f"https://raw.githubusercontent.com/{self.location}/{self.revision}/{name}"
        return f"https://github.com/{self.location}/releases/download/{self.revision}/{name}"

    def _cached(self, client, url, *, max_bytes=None, expected=""):
        home = (
            self.cache_dir or os.getenv("ARENA_CACHE_HOME") or Path.home() / ".cache/lightningarena"
        )
        root = Path(home).expanduser() / self.provider
        entry = root / hashlib.sha256(url.encode()).hexdigest()
        if root.is_symlink() or entry.is_symlink():
            raise SourceError("Link in dataset cache")
        if not entry.exists():
            if self.mode == "offline":
                raise SourceError("File absent from offline cache")
            root.mkdir(mode=0o700, parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=root) as stage:
                digest = hashlib.sha256()
                with (Path(stage) / "content").open("xb") as stream:
                    for chunk in _fetch(client, url, max_bytes=max_bytes):
                        digest.update(chunk)
                        stream.write(chunk)
                if expected and expected != digest.hexdigest():
                    raise SourceError("Dataset checksum mismatch")
                (Path(stage) / "sha256").write_text(digest.hexdigest(), encoding="ascii")
                try:
                    os.rename(stage, entry)
                except OSError:
                    if not entry.is_dir():  # An overlapping reader may have finished first.
                        raise
        checksum = entry / "sha256"
        file = entry / "content"
        if checksum.is_symlink() or checksum.stat().st_size != 64:
            raise SourceError("Invalid cache entry")
        recorded = checksum.read_text(encoding="ascii")
        if expected and expected != recorded:
            raise SourceError("Dataset checksum mismatch")
        _check(file, recorded)
        return file

    def _metadata(self, client, url):
        if self.mode == "stream":
            data = b"".join(_fetch(client, url, max_bytes=_META_BYTES))
        else:
            data = self._cached(client, url, max_bytes=_META_BYTES).read_bytes()
        return json.loads(data)

    def _files(self, client):
        if self.file:
            return [self.file]
        if self.provider == "huggingface":
            url = f"https://huggingface.co/api/datasets/{self.location}/revision/{self.revision}"
            names = [item["rfilename"] for item in self._metadata(client, url)["siblings"]]
        else:
            names = []
            for page in range(1, 101):
                args = urlencode(
                    {
                        "Revision": self.revision,
                        "Recursive": True,
                        "PageNumber": page,
                        "PageSize": 100,
                    }
                )
                url = f"https://modelscope.cn/api/v1/datasets/{self.location}/repo/tree?{args}"
                result = self._metadata(client, url)["Data"]
                items = result["Files"]
                names.extend(item["Path"] for item in items)
                if len(names) >= result["TotalCount"]:
                    break
                if not items:
                    raise SourceError("Incomplete file listing")
            else:
                raise SourceError("Too many dataset files, specify a file")
        prefix = self.subset + "/" if self.subset else ""
        pattern = re.compile(
            re.escape(prefix)
            + r"(?:data/)?"
            + re.escape(self.split)
            + r"(?:-(\d+)-of-(\d+))?\.(?:jsonl(?:\.gz)?|json|parquet)"
        )
        selected = {}
        for name in names:
            match = pattern.fullmatch(name)
            if not match:
                continue
            index, count = int(match[1] or 0), int(match[2] or 1)
            if index in selected:
                raise SourceError("Ambiguous split, specify a file")
            selected[index] = (count, name)
        if not selected:
            raise SourceError("No unambiguous files for this split, specify subset or file")
        if any(count != len(selected) or index >= count for index, (count, _) in selected.items()):
            raise SourceError("Missing or inconsistent dataset shards")
        files = [selected[index][1] for index in sorted(selected)]
        if len({(Path(name).parent, Path(name).suffix) for name in files}) != 1:
            raise SourceError("Inconsistent shard locations or formats")
        if len(selected) > 1 and self.sha256:
            raise SourceError("A file digest requires a single file")
        return files

    def _read(self, client, name):
        suffix = (
            ".jsonl.gz" if str(name).lower().endswith(".jsonl.gz") else Path(name).suffix.lower()
        )
        if suffix not in _EXTENSIONS:
            raise SourceError("Supported dataset formats are JSONL, JSONL.gz, JSON and Parquet")
        if self.provider == "local":
            path = Path(name).expanduser()
            if not path.is_file() or path.is_symlink():
                raise SourceError("Expected a regular local file")
            if self.sha256:
                _check(path, self.sha256)
        elif self.mode == "stream":
            if suffix == ".parquet":
                with _Ranges(client, self._url(name)) as remote:
                    yield from read_parquet(remote)
            else:
                with closing(_fetch(client, self._url(name))) as chunks:
                    yield from _text_rows(chunks, suffix)
            return
        else:
            path = self._cached(client, self._url(name), expected=self.sha256)
        with path.open("rb") as stream:
            if suffix == ".parquet":
                yield from read_parquet(stream)
            else:
                yield from _text_rows(iter(lambda: stream.read(65536), b""), suffix)

    def rows(self) -> Iterator[dict]:
        try:
            if self.provider == "local":
                yield from self._read(None, self.location)
                return
            with httpx.Client(
                headers={"Accept-Encoding": "identity"},
                event_hooks={"request": [self._allow_request]},
                transport=self.transport,
                follow_redirects=True,
                timeout=30,
            ) as client:
                for name in self._files(client):
                    yield from self._read(client, name)
        except SourceError:
            raise
        except (
            httpx.HTTPError,
            httpx.InvalidURL,
            OSError,
            EOFError,
            zlib.error,
            LookupError,
            ValueError,
            TypeError,
            RecursionError,
        ):
            # Exclude response data, signed links and local file contents from diagnostics.
            raise SourceError("Cannot read dataset file or metadata") from None
