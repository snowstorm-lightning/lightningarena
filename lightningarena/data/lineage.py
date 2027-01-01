"""Versioned references and a local, rebuildable index of producer-owned facts."""

import json
import re
import tempfile
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path

from lightningarena.core import canonical, digest

PROJECTS = ("arena", "mind", "lab")
# The type list is closed. In particular, core fields such as Evaluation.candidate
# cannot acquire a second writer via this index.
OWNERS = {
    "derived_from": PROJECTS,
    "generated_by": PROJECTS,
    "used_dataset": ("mind",),
    "initialized_from": ("mind",),
    "planned_input": ("lab",),
    "tests_hypothesis": ("lab",),
    "compared_with": ("lab",),
    "supports": ("lab",),
    "contradicts": ("lab",),
}


@dataclass(frozen=True)
class ObjectRef:
    project: str
    kind: str
    id: str
    version: str
    digest: str | None = None

    def __post_init__(self):
        if (
            self.project not in PROJECTS
            or not isinstance(self.kind, str)
            or not re.fullmatch(r"[a-z][a-z0-9_]*", self.kind)
            or any(
                not isinstance(v, str) or not v.strip() or not v.isprintable()
                for v in (self.id, self.version)
            )
        ):
            raise ValueError("Invalid object reference")
        if self.digest is not None and (
            not isinstance(self.digest, str)
            or not re.fullmatch(r"(?:sha256:)?[0-9a-f]{64}", self.digest)
        ):
            raise ValueError("Invalid object digest")

    @property
    def key(self):
        return self.project, self.kind, self.id, self.version

    def to_dict(self):
        obj = {"project": self.project, "kind": self.kind, "id": self.id, "version": self.version}
        if self.digest is not None:
            obj["digest"] = self.digest
        return obj


@dataclass(frozen=True)
class Relation:
    type: str
    source: ObjectRef
    target: ObjectRef
    producer: str
    supersedes: str | None = field(default=None, kw_only=True)

    def __post_init__(self):
        if (
            not isinstance(self.type, str)
            or not isinstance(self.source, ObjectRef)
            or not isinstance(self.target, ObjectRef)
            or self.producer != self.source.project
            or self.producer not in OWNERS.get(self.type, ())
            or self.source.key == self.target.key
        ):
            raise ValueError("Invalid relation type, owner or endpoints")
        kinds = self.source.kind, self.target.kind
        if kinds in {("episode", "task"), ("evaluation", "candidate")}:
            raise ValueError("Core relationship is managed by its typed field")
        if self.type == "used_dataset" and kinds != ("training_run", "dataset"):
            raise ValueError("Expected a training run and dataset")
        if self.supersedes is not None and (
            not isinstance(self.supersedes, str)
            or not re.fullmatch("[0-9a-f]{64}", self.supersedes)
        ):
            raise ValueError("Invalid superseded relation ID")

    def _payload(self):
        obj = {
            "schema_version": "1.0",
            "type": self.type,
            "source": self.source.to_dict(),
            "target": self.target.to_dict(),
            "producer": self.producer,
        }
        if self.supersedes is not None:
            obj["supersedes"] = self.supersedes
        return obj

    @property
    def id(self):
        return digest(self._payload())

    def to_dict(self):
        return {"id": self.id, **self._payload()}

    @classmethod
    def from_dict(cls, obj):
        try:
            edge = cls(
                obj["type"],
                ObjectRef(**obj["source"]),
                ObjectRef(**obj["target"]),
                obj["producer"],
                supersedes=obj.get("supersedes"),
            )
        except (TypeError, KeyError) as exc:
            raise ValueError("Malformed relation") from exc
        if edge.to_dict() != obj:
            raise ValueError("Invalid relation ID, fields or schema version")
        return edge


def _unique_keys(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate lineage field")
    return result


def _records(path: Path):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Expected a regular relation file")
    with path.open(encoding="utf-8") as stream:
        for number, line in enumerate(stream, 1):
            try:
                yield Relation.from_dict(json.loads(line, object_pairs_hook=_unique_keys))
            except ValueError as exc:
                raise ValueError(f"Invalid relation on line {number}") from exc


def _validate(index: dict[str, Relation]) -> set[str]:
    """Resolve corrections against the complete batch, regardless of input order."""
    replaced = set()
    versions = {}
    for edge in index.values():
        for ref in (edge.source, edge.target):
            if ref.digest:
                sha = ref.digest.removeprefix("sha256:")
                if versions.setdefault(ref.key, sha) != sha:
                    raise ValueError("Conflicting digests for one object version")
        if edge.supersedes:
            prev = index.get(edge.supersedes)
            if (
                prev is None
                or edge.supersedes in replaced
                or prev.type != edge.type
                or prev.source.key != edge.source.key
                or prev.target.key == edge.target.key
            ):
                raise ValueError("Missing, conflicting or unrelated correction")
            replaced.add(edge.supersedes)
    active = set()
    for key, edge in index.items():
        if key not in replaced:
            endpoints = edge.type, edge.source.key, edge.target.key
            if endpoints in active:
                raise ValueError("Duplicate relationship with inconsistent metadata")
            active.add(endpoints)
    return replaced


def read_relations(path: Path, *, history=False) -> list[Relation]:
    index = {edge.id: edge for edge in _records(Path(path))}
    replaced = _validate(index)
    return [edge for key, edge in index.items() if history or key not in replaced]


def merge_relations(
    path: Path, relations: Iterable[Relation], *, producer: str | None = None
) -> int:
    """Validate and replace an index atomically. Return the number of new records."""
    if producer is not None and producer not in PROJECTS:
        raise ValueError("Unknown producer")
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    lock = path.with_name(f".{path.name}.lock")
    lock.touch(exist_ok=False)
    try:
        index = {}
        if path.exists() or path.is_symlink():
            index = {edge.id: edge for edge in _records(path)}
        original_size = len(index)
        for edge in relations:
            if not isinstance(edge, Relation) or (
                producer is not None and edge.producer != producer
            ):
                raise ValueError("Unexpected relation producer")
            index[edge.id] = edge
        _validate(index)
        added = len(index) - original_size
        if added or not path.exists():
            with tempfile.TemporaryDirectory(dir=path.parent) as directory:
                staging = Path(directory) / "index"
                with staging.open("x", encoding="utf-8", newline="\n") as out:
                    for edge in index.values():
                        out.write(canonical(edge.to_dict()) + "\n")
                staging.replace(path)
        return added
    finally:
        lock.unlink()


def _merge(args):
    rows = (edge for src in args.inputs for edge in _records(src))
    print(canonical({"added": merge_relations(args.index, rows, producer=args.producer)}))
    return 0


def _query(args):
    for edge in read_relations(args.index, history=args.history):
        if (
            (not args.type or edge.type == args.type)
            and (not args.producer or edge.producer == args.producer)
            and (not args.source or edge.source.id == args.source)
            and (not args.target or edge.target.id == args.target)
        ):
            print(canonical(edge.to_dict()))
    return 0


def add_parser(subparsers):
    parser = subparsers.add_parser("relations", help="Merge or query versioned lineage facts")
    actions = parser.add_subparsers(required=True)
    merge = actions.add_parser("merge", help="Import records from one trusted producer")
    merge.add_argument("index", type=Path)
    merge.add_argument("inputs", nargs="+", type=Path)
    merge.add_argument("--producer", choices=PROJECTS, required=True)
    merge.set_defaults(handler=_merge)
    query = actions.add_parser("query", help="Emit matching relations as JSONL")
    query.add_argument("index", type=Path)
    query.add_argument("--producer", choices=PROJECTS)
    query.add_argument("--type", choices=sorted(OWNERS))
    query.add_argument("--source")
    query.add_argument("--target")
    query.add_argument("--history", action="store_true")
    query.set_defaults(handler=_query)
