"""Immutable local collections. Private inputs never double as training exports."""

import asyncio
import hashlib
import json
import os
import shutil
import tempfile
from collections import Counter
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from dataclasses import asdict
from itertools import islice
from pathlib import Path

from lightningarena.core import canonical, digest
from lightningarena.data.lineage import ObjectRef, Relation
from lightningarena.data.records import Example, RawRecord, identifier, permissions
from lightningarena.workspaces import freeze


def data_home() -> Path:
    return Path(os.getenv("ARENA_DATA_HOME") or "~/data/lightningarena").expanduser()


def file_hash(path: Path):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Missing file or unexpected link")
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


@contextmanager
def new_directory(destination):
    """Publish a complete, new directory or leave the old one untouched."""
    path = Path(destination).expanduser().absolute()
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.exists() or path.is_symlink():
        raise FileExistsError(f"Destination already exists: {path}")
    temp = Path(tempfile.mkdtemp(dir=path.parent, prefix=".building-"))
    try:
        yield temp
        temp.rename(path)
    finally:
        if temp.exists():
            shutil.rmtree(temp)


def _read_row(data):
    row = data["example"]
    return Example.from_row(
        row, RawRecord(**row["source"]), split=row["split"], allowed_uses=row["allowed_uses"]
    )


def unverified(example):
    if example.ready:
        return {"verification": "unverified"}
    return {"verification": "partial" if example.samples else "unverifiable"}


async def verify_reference(example):
    """Only this path may promote an imported answer to verified."""
    if not example.ready or not example.solution.strip():
        return unverified(example)
    task = example.task()
    grader = example.evaluator()
    candidate = freeze(task, {"solution.py": example.solution})
    result = await grader.evaluate(candidate)
    return {
        "verification": "verified" if result.verdict == "ac" else "failed",
        "task_digest": task.fingerprint,
        "evaluation": asdict(result),
        "image": grader.runtime.image,
    }


async def verify_references(examples, jobs=1):
    """Bound both Docker concurrency and the number of rows resident in memory."""
    if not isinstance(jobs, int) or isinstance(jobs, bool) or jobs < 1:
        raise ValueError("Expected a positive number of verification jobs")
    stream = iter(examples)
    while rows := list(islice(stream, jobs)):
        # Wait for cleanup even when a sibling fails, and preserve source order.
        results = await asyncio.gather(
            *(verify_reference(row) for row in rows), return_exceptions=True
        )
        for row, check in zip(rows, results, strict=True):
            if isinstance(check, BaseException):
                raise check
            yield row, check


class Dataset:
    """A trusted local import or release, with content checks before consumption."""

    FILES = ("examples.jsonl", "relations.jsonl")

    def __init__(self, path):
        self.path = Path(path).expanduser()
        try:
            file = self.path / "manifest.json"
            if file.is_symlink() or self.path.is_symlink():
                raise ValueError("Linked dataset")
            meta = json.loads(file.read_bytes())
            sha = meta.pop("digest")
            if (
                sha != digest(meta)
                or meta["schema_version"] != "1.0"
                or meta["kind"] not in {"import", "dataset"}
                or set(meta["files"]) != set(self.FILES)
            ):
                raise ValueError("Invalid dataset manifest")
            self.ref = ObjectRef("arena", meta["kind"], meta["id"], meta["version"], sha)
            self.manifest = {**meta, "digest": sha}
        except (KeyError, TypeError, AttributeError, json.JSONDecodeError) as exc:
            raise ValueError("Malformed dataset manifest") from exc
        self.check_files()

    def check_files(self):
        for name in self.FILES:
            if file_hash(self.path / name) != self.manifest["files"][name]:
                raise ValueError("Dataset digest mismatch")

    def entries(self) -> Iterator[tuple[Example, dict]]:
        self.check_files()
        count = 0
        with (self.path / "examples.jsonl").open(encoding="utf-8") as stream:
            for line in stream:
                try:
                    item = json.loads(line)
                    example = _read_row(item)
                    check = item["verification"]
                except (ValueError, KeyError, TypeError, AttributeError):
                    raise ValueError(f"Invalid dataset record {count + 1}") from None
                yield example, check
                count += 1
        if count != self.manifest["rows"]:
            raise ValueError("Dataset count mismatch")

    def examples(self) -> Iterator[Example]:
        return (example for example, _ in self.entries())

    def get(self, key: str) -> Example:
        for example in self.examples():
            if example.id == key:
                return example
        raise ValueError("Unknown example ID")

    @classmethod
    def list(cls, root=None):
        root = Path(root or data_home())
        for pattern in ("imports/*/manifest.json", "datasets/*/*/manifest.json"):
            for file in sorted(root.glob(pattern)):
                if not file.parent.name.startswith("."):
                    yield cls(file.parent)


class _Writer:
    def __init__(self, path):
        self.path = path
        self.ids = set()
        self.splits = {}
        self.identities = {}
        self.counts = Counter()
        self.verifications = Counter()
        self.issues = Counter()
        self.duplicates = 0

    def include(self, example):
        for key in (
            ("group", example.group_id),
            ("prompt", example.prompt_digest),
            ("id", example.id),
        ):
            if self.splits.setdefault(key, example.split) != example.split:
                raise ValueError("Train/holdout overlap: conflicting source group, ID or prompt")
        content = digest(
            [
                example.prompt_digest,
                example.interface,
                example.signature,
                example.starter,
                example.samples and [asdict(c) for c in example.samples],
                [asdict(c) for c in example.checks],
                example.solution,
            ]
        )
        if content in self.identities:
            if self.identities[content] != example.allowed_uses:
                raise ValueError("Duplicate has conflicting permissions")
            self.duplicates += 1
            return False
        if example.id in self.ids:
            raise ValueError(f"Conflicting example ID: {example.id}")
        self.ids.add(example.id)
        self.identities[content] = example.allowed_uses
        return True

    def add(self, data, relations, example, verification):
        self.counts[example.split] += 1
        self.verifications[verification["verification"]] += 1
        self.issues.update(example.issues)
        data.write(canonical({"example": asdict(example), "verification": verification}) + "\n")
        edge = Relation("derived_from", example.ref, example.source.ref, "arena")
        relations.write(canonical(edge.to_dict()) + "\n")

    def finish(self, kind, name, version, **extra):
        if not self.ids:
            raise ValueError("No records to publish")
        meta = {
            "schema_version": "1.0",
            "kind": kind,
            "id": identifier(name),
            "version": version,
            "rows": len(self.ids),
            "splits": dict(self.counts),
            "verification": dict(self.verifications),
            "issues": dict(self.issues),
            "duplicates": self.duplicates,
            "files": {name: file_hash(self.path / name) for name in Dataset.FILES},
            **extra,
        }
        (self.path / "manifest.json").write_text(
            canonical({**meta, "digest": digest(meta)}) + "\n", encoding="utf-8"
        )


@contextmanager
def _streams(path):
    with (
        (path / "examples.jsonl").open("x", encoding="utf-8") as rows,
        (path / "relations.jsonl").open("x", encoding="utf-8") as edges,
    ):
        yield rows, edges


def ingest(
    name: str,
    rows: Iterable[dict],
    *,
    provider="local",
    location="",
    revision="",
    subset="",
    file="",
    split=None,
    license="",
    allowed_uses=(),
    adapter="arena",
    root=None,
):
    """Consume an iterable once. External verification labels never establish trust."""
    from lightningarena.data import contests, humaneval, mbpp

    converters = {
        "arena": None,
        "mbpp": mbpp.normalize,
        "humaneval": humaneval.normalize,
        "codecontests": contests.normalize,
    }
    if adapter not in converters:
        raise ValueError("Unknown data adapter")
    convert = converters[adapter]
    grants = permissions(allowed_uses)
    destination = Path(root or data_home()) / "imports" / identifier(name)
    with new_directory(destination) as path:
        writer = _Writer(path)
        with _streams(path) as (data, relations):
            for n, original in enumerate(rows, 1):
                try:
                    row = convert(original) if convert else original
                    source = RawRecord(
                        provider,
                        location,
                        revision,
                        str(row.get("source_id", row["id"])),
                        digest(original),
                        license,
                        row.get("interface", subset) if provider == "oj" else subset,
                        file,
                    )
                    example = Example.from_row(row, source, split=split, allowed_uses=grants)
                    if writer.include(example):
                        writer.add(data, relations, example, unverified(example))
                except (KeyError, AttributeError, TypeError, ValueError, RecursionError) as exc:
                    reason = str(exc) if isinstance(exc, ValueError) else "Invalid structure"
                    raise ValueError(f"Record {n} rejected: {reason}") from None
        writer.finish("import", name, "1", adapter=adapter)
    return Dataset(destination)


async def publish(name: str, version: str, imports, *, verify=False, jobs=1, root=None):
    """Build a self-contained release. Fail closed on runtime or permission errors."""
    if (
        not isinstance(version, str)
        or not version
        or len(version) > 80
        or not all(c.isascii() and (c.isalnum() or c in "._-") for c in version)
        or version.startswith(".")
    ):
        raise ValueError("Invalid dataset version")
    parents = [d if isinstance(d, Dataset) else Dataset(d) for d in imports]
    if any(parent.ref.kind != "import" for parent in parents):
        raise ValueError("Publish from original imports, not prior releases")
    destination = Path(root or data_home()) / "datasets" / identifier(name) / version
    with new_directory(destination) as path:
        writer = _Writer(path)
        with _streams(path) as (data, relations):
            examples = (
                example
                for parent in parents
                for example in parent.examples()
                if writer.include(example)
            )
            if verify:
                async for example, check in verify_references(examples, jobs):
                    writer.add(data, relations, example, check)
            else:
                for example in examples:
                    writer.add(data, relations, example, unverified(example))
        writer.finish(
            "dataset",
            name,
            version,
            parents=[p.ref.to_dict() for p in parents],
            verification_requested=verify,
        )
    return Dataset(destination)
