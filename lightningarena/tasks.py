"""Versioned, public, small text tasks. Load only explicitly listed files."""

import hashlib
import re
import tomllib
from dataclasses import asdict, dataclass
from pathlib import Path, PurePosixPath

from lightningarena.artifacts import ContentPart
from lightningarena.core import InvalidTaskError, digest
from lightningarena.evaluation.algorithm import Case

EXAMPLES = Path(__file__).parent / "datasets/examples"
TOOLS = (
    "list_files",
    "file_info",
    "read_file",
    "search",
    "write_file",
    "edit_file",
    "apply_patch",
    "run_tests",
    "get_diff",
    "finish",
)


def checked_path(name: str) -> str:
    if not isinstance(name, str) or len(name) > 240 or not re.fullmatch(r"[\w./-]+", name):
        raise ValueError("Invalid file path")
    path = PurePosixPath(name)
    if (
        not path.parts
        or path.is_absolute()
        or str(path) != name
        or any(p.startswith(".") or p == "__pycache__" for p in path.parts)
    ):
        raise ValueError("Path outside workspace")
    return name


def git_tree(files: dict[str, str]) -> str:
    """Verify a Git tree of regular non-executable UTF-8 files without a checkout."""

    def oid(kind, data):
        return hashlib.sha1(f"{kind} {len(data)}\0".encode() + data, usedforsecurity=False).digest()

    def tree(entries):
        blobs, dirs = {}, {}
        for path, value in entries.items():
            name, _, tail = path.partition("/")
            if tail:
                dirs.setdefault(name, {})[tail] = value
            else:
                blobs[name] = oid("blob", value.encode())
        items = {k: b"100644 " + k.encode() + b"\0" + v for k, v in blobs.items()}
        for name, children in dirs.items():
            items[name + "/"] = b"40000 " + name.encode() + b"\0" + tree(children)
        return oid("tree", b"".join(items[k] for k in sorted(items)))

    return tree(files).hex()


@dataclass(frozen=True)
class Task:
    id: str
    version: str
    kind: str
    instructions: str
    files: tuple[tuple[str, str], ...]
    submit: tuple[str, ...]
    interface: str | None = None
    samples: tuple[Case, ...] = ()
    base_commit: str | None = None
    commands: tuple[tuple[str, tuple[str, ...]], ...] = ()
    language: str = "python"
    signature: str | None = None
    tools: tuple[str, ...] = TOOLS
    parts: tuple[ContentPart, ...] = ()

    def __post_init__(self):
        if any(case.is_hidden for case in self.samples):
            raise InvalidTaskError("Private checks cannot appear in public task samples")

    @property
    def fingerprint(self):
        return digest(asdict(self))

    def accepts(self, path: str):
        parts = PurePosixPath(checked_path(path))
        return any(
            len(parts.parts) == len(PurePosixPath(p).parts) and parts.match(p) for p in self.submit
        )


def _read(root: Path, name: str):
    path = root
    for part in checked_path(name).split("/"):
        path = path / part
        if path.is_symlink():
            raise InvalidTaskError("Links are not allowed")
    if not path.is_file() or path.stat().st_size > 131072:
        raise InvalidTaskError("Invalid task file")
    return path.read_bytes().decode()


def load_task(name: str | Path, interface: str | None = None) -> Task:
    """Load a packaged example by ID or a trusted directory by explicit path."""
    root = EXAMPLES / name if isinstance(name, str) and name in {"two-sum", "stats"} else Path(name)
    try:
        data = tomllib.loads(_read(root, "task.toml"))
        common = {k: data[k] for k in ("id", "version", "kind", "instructions", "language")}
        if (
            not all(isinstance(v, str) and v for v in common.values())
            or common["language"] != "python"
        ):
            raise InvalidTaskError("Invalid task metadata")
        if not re.fullmatch(r"[a-z0-9_-]+", common["id"]):
            raise InvalidTaskError("Invalid identifier")
        submit = tuple(data["submit"])
        for pattern in submit:
            checked_path(pattern.replace("*", "file"))
        if data["kind"] == "algorithm":
            interface = interface or "function"
            if interface not in {"function", "stdio"} or submit != ("solution.py",):
                raise InvalidTaskError("Invalid algorithm interface")
            view = data["interfaces"][interface]
            samples = tuple(Case(item["input"], item["output"]) for item in view["samples"])
            if not samples or not all(
                isinstance(v, str) for c in samples for v in (c.input, c.output)
            ):
                raise InvalidTaskError("Missing public samples")
            return Task(
                **common,
                files=(("solution.py", view["starter"]),),
                submit=submit,
                interface=interface,
                samples=samples,
                signature=view.get("signature"),
            )
        if data["kind"] != "repository" or interface or not submit:
            raise InvalidTaskError("Invalid repository task")
        if not 0 < len(data["files"]) <= 64:
            raise InvalidTaskError("Invalid file count")
        files = {checked_path(k): _read(root, f"workspace/{k}") for k in data["files"]}
        if git_tree(files) != data["base_tree"] or not re.fullmatch(
            "[a-f0-9]{40}", data["base_commit"]
        ):
            raise InvalidTaskError("Repository snapshot mismatch")
        commands = data["commands"]
        for argv in commands.values():
            if (
                not isinstance(argv, list)
                or argv[:4] != ["python", "-B", "-m", "unittest"]
                or not all(isinstance(x, str) and re.fullmatch(r"[\w.-]+", x) for x in argv)
            ):
                raise InvalidTaskError("Invalid test command")
        if "test" not in commands:
            raise InvalidTaskError("Missing test command")
        return Task(
            **common,
            files=tuple(sorted(files.items())),
            submit=submit,
            commands=tuple((k, tuple(v)) for k, v in commands.items()),
            base_commit=data["base_commit"],
            tools=(*TOOLS, "run_command"),
        )
    except (KeyError, ValueError, TypeError, OSError) as exc:
        raise InvalidTaskError("Invalid task or unavailable interface") from exc
