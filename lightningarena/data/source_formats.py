"""Read only data formats. Never import or invoke dataset-supplied Python."""

import codecs
import gzip
import io
import json
import os
import tempfile
from collections.abc import Iterable, Iterator
from itertools import chain, islice
from pathlib import Path
from typing import BinaryIO


class SourceError(ValueError):
    """A public source, cached copy or input file could not be read safely."""


def _object(row) -> dict:
    if not isinstance(row, dict):
        raise SourceError("Each dataset row must be a JSON object")
    return row


def _invalid_constant(_):
    raise SourceError("Non-finite JSON number")


class _Chunks(io.RawIOBase):
    """Feed a non-seekable response to gzip without retaining earlier chunks."""

    def __init__(self, chunks):
        self.chunks = iter(chunks)
        self.pending = memoryview(b"")

    def readable(self):
        return True

    def readinto(self, buf):
        while not self.pending:
            chunk = next(self.chunks, None)
            if chunk is None:
                return 0
            self.pending = memoryview(chunk)
        size = min(len(buf), len(self.pending))
        buf[:size] = self.pending[:size]
        self.pending = self.pending[size:]
        return size


def read_gzip(chunks: Iterable[bytes]) -> Iterator[dict]:
    with io.BufferedReader(_Chunks(chunks)) as stream, gzip.GzipFile(fileobj=stream) as file:
        yield from read_json(iter(lambda: file.read1(65536), b""), lines=True)


def read_json(chunks: Iterable[bytes], *, lines: bool) -> Iterator[dict]:
    """Incremental JSONL or a single object / array of objects, with strict framing."""
    utf8 = codecs.getincrementaldecoder("utf-8-sig")()
    decoder = json.JSONDecoder(parse_constant=_invalid_constant)
    state = "lines" if lines else "start"
    text = ""
    for chunk in chain(chunks, (None,)):
        final = chunk is None
        text += utf8.decode(chunk or b"", final=final)
        while text := text.lstrip():
            if state == "lines":
                line, sep, rest = text.partition("\n")
                if not sep and not final:
                    break
                yield _object(decoder.decode(line))
                text = rest
                continue
            if state == "start" and text.startswith("["):
                text, state = text[1:], "first"
                continue
            if state in {"first", "separator"} and text.startswith("]"):
                text, state = text[1:], "end"
                continue
            if state == "separator" and text.startswith(","):
                text, state = text[1:], "next"
                continue
            if state in {"end", "separator"} or not text.startswith("{"):
                raise SourceError("Invalid JSON dataset structure")
            try:
                row, index = decoder.raw_decode(text)
            except json.JSONDecodeError:
                if final:
                    raise SourceError("Incomplete or invalid JSON dataset") from None
                break
            yield row
            text = text[index:]
            state = "end" if state == "start" else "separator"
        if len(text) > 16 * 1024 * 1024:
            raise SourceError("JSON record too large or malformed")
    if state not in {"end", "lines"}:
        raise SourceError("Incomplete JSON dataset")


def _arrow():
    try:
        import pyarrow
        import pyarrow.parquet
    except ImportError:
        raise SourceError("Parquet support requires the optional pyarrow dependency") from None
    return pyarrow


def read_parquet(file: BinaryIO) -> Iterator[dict]:
    pa = _arrow()
    with pa.parquet.ParquetFile(file, arrow_extensions_enabled=False, pre_buffer=False) as table:
        for batch in table.iter_batches(batch_size=256, use_threads=False):
            yield from batch.to_pylist()


def write_parquet(path: str | Path, rows: Iterable[dict]) -> None:
    """Publish a new Parquet file in bounded batches. Reject implicit schema changes."""
    pa = _arrow()
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    stream = iter(rows)
    batches = iter(lambda: list(islice(stream, 512)), [])
    first = next(batches, None)
    if not first:
        raise SourceError("Cannot infer a Parquet schema from an empty dataset")
    schema = pa.Table.from_pylist(first).schema
    with tempfile.TemporaryDirectory(dir=target.parent) as folder:
        tmp = Path(folder) / "shard"
        with pa.parquet.ParquetWriter(tmp, schema) as writer:
            for batch in chain((first,), batches):
                table = pa.Table.from_pylist(batch, schema=schema)
                if table.to_pylist() != batch:
                    raise SourceError("Inconsistent Parquet fields or values")
                writer.write_table(table)
        os.link(tmp, target)
