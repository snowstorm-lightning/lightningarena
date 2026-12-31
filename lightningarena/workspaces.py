"""A bounded text tree is authoritative. Running programs never write back into it."""

import difflib
import re
from dataclasses import dataclass
from pathlib import PurePosixPath

from lightningarena.core import InvalidCandidateError, digest
from lightningarena.tasks import Task, checked_path


def validate_tree(files):
    if len(files) > 64:
        raise ValueError("Too many files")
    size = 0
    for name, text in files.items():
        checked_path(name)
        if any(str(parent) in files for parent in PurePosixPath(name).parents):
            raise ValueError("File conflicts with directory")
        if not isinstance(text, str) or "\0" in text or len(text.encode()) > 131072:
            raise ValueError("Invalid text or oversized file")
        size += len(text.encode())
    if size > 1048576:
        raise ValueError("Workspace too large")


def diff(base, files):
    lines = []
    for name in sorted(base.keys() | files.keys()):
        if base.get(name) == files.get(name):
            continue
        old = f"a/{name}" if name in base else "/dev/null"
        new = f"b/{name}" if name in files else "/dev/null"
        changes = difflib.unified_diff(
            base.get(name, "").splitlines(True), files.get(name, "").splitlines(True), old, new
        )
        for line in changes:
            lines.append(line if line.endswith("\n") else line + "\n\\ No newline at end of file\n")
        if not base.get(name) and not files.get(name):
            lines.append(f"--- {old}\n+++ {new}\n@@ -0,0 +0,0 @@\n")
    return "".join(lines)


def apply_patch(base, patch, allowed):
    """Parse unified text hunks with exact context. Reject partial or fuzzy application."""
    if not isinstance(patch, str) or not 0 < len(patch) <= 2097152:
        raise ValueError("Invalid patch size")
    lines = []
    for line in patch.splitlines(True):
        if line.rstrip("\n") == "\\ No newline at end of file":
            if not lines:
                raise ValueError("Invalid newline marker")
            lines[-1] = lines[-1].removesuffix("\n")
        else:
            lines.append(line)
    pos = 0
    result = dict(base)
    touched = set()

    def take():
        nonlocal pos
        if pos >= len(lines):
            raise ValueError("Incomplete patch")
        pos += 1
        return lines[pos - 1]

    def header(prefix):
        line = take().rstrip("\n")
        if not line.startswith(prefix):
            raise ValueError("Expected unified diff headers")
        path = line[len(prefix) :]
        return (
            None
            if path == "/dev/null"
            else checked_path(path.removeprefix("a/" if prefix == "--- " else "b/"))
        )

    while pos < len(lines):
        old, new = header("--- "), header("+++ ")
        name = old or new
        if not name or (old and new and old != new) or name in touched or not allowed(name):
            raise ValueError("Patch path not allowed")
        if (old is None) != (name not in base):
            raise ValueError("Patch base mismatch")
        touched.add(name)
        source = base.get(name, "").splitlines(True)
        output, cursor = [], 0
        while True:
            hunk = re.fullmatch(
                r"@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@.*", take().rstrip("\n")
            )
            if not hunk:
                raise ValueError("Invalid hunk")
            start, removed, target, added = map(int, hunk.groups("1"))
            offset = start - bool(removed)
            if not cursor <= offset <= len(source):
                raise ValueError("Invalid offset")
            output.extend(source[cursor:offset])
            cursor = offset
            if len(output) != target - bool(added):
                raise ValueError("Invalid destination offset")
            while removed or added:
                line = take()
                kind, content = line[0], line[1:]
                if kind not in " +-":
                    raise ValueError("Invalid patch line")
                if kind != "+":
                    if not removed or cursor >= len(source) or source[cursor] != content:
                        raise ValueError("Context mismatch")
                    cursor += 1
                    removed -= 1
                if kind != "-":
                    if not added:
                        raise ValueError("Unexpected addition")
                    output.append(content)
                    added -= 1
            if pos == len(lines) or not lines[pos].startswith("@@ "):
                break
        output.extend(source[cursor:])
        if new:
            result[name] = "".join(output)
        elif output:
            raise ValueError("Incomplete deletion")
        else:
            del result[name]
    validate_tree(result)
    return result


@dataclass(frozen=True)
class Candidate:
    task_digest: str
    base_commit: str | None
    interface: str | None
    language: str
    source: str | None
    patch: str | None
    changed: tuple[str, ...]
    sha256: str

    def restore(self, task: Task):
        try:
            base = dict(task.files)
            if task.kind == "algorithm":
                files = {"solution.py": self.source}
            else:
                files = apply_patch(base, self.patch, task.accepts) if self.patch else base
            if freeze(task, files) != self:
                raise InvalidCandidateError("Candidate mismatch")
            return files
        except (TypeError, ValueError) as exc:
            raise InvalidCandidateError("Invalid candidate or task version") from exc


def freeze(task: Task, files: dict) -> Candidate:
    validate_tree(files)
    base = dict(task.files)
    paths = sorted(base.keys() | files.keys())
    changed = tuple(p for p in paths if task.accepts(p) and base.get(p) != files.get(p))
    if task.kind == "algorithm" and "solution.py" not in files:
        raise InvalidCandidateError("Solution file missing")
    subset = {p: files[p] for p in files if task.accepts(p)}
    original = {p: base[p] for p in base if task.accepts(p)}
    fields = {
        "task_digest": task.fingerprint,
        "base_commit": task.base_commit,
        "interface": task.interface,
        "language": task.language,
        "source": files.get("solution.py") if task.interface else None,
        "patch": None if task.interface else diff(original, subset),
        "changed": changed,
    }
    return Candidate(**fields, sha256=digest(fields))


class Workspace:
    def __init__(self, task):
        self.task = task
        self.files = dict(task.files)
        validate_tree(self.files)

    @property
    def version(self):
        return digest(self.files)

    def writable(self, path):
        return path in dict(self.task.files) or self.task.accepts(path)

    def tool(
        self, name, *, path=None, text=None, old=None, new=None, patch=None, query=None, offset=0
    ):
        if not isinstance(offset, int) or isinstance(offset, bool) or offset < 0:
            raise ValueError("Expected a positive offset or zero")
        if path is not None:
            checked_path(path)
        if name == "list_files":
            return "\n".join(sorted(self.files))[offset:]
        if name == "get_diff":
            return diff(dict(self.task.files), self.files)[offset:]
        if name == "search":
            if not isinstance(query, str) or not query:
                raise ValueError("Search requires literal text")
            return "\n".join(
                f"{p}:{i}: {line}"
                for p, data in sorted(self.files.items())
                for i, line in enumerate(data.splitlines(), 1)
                if query in line
            )[offset:]
        if name == "apply_patch":
            edited = apply_patch(self.files, patch, self.writable)
        else:
            checked_path(path)
            if name == "read_file":
                return self.files[path][offset:]
            if name == "file_info":
                return f"{path} chars={len(self.files[path])} lines={len(self.files[path].splitlines())}"
            if not self.writable(path):
                raise ValueError("Write not permitted")
            if name == "edit_file":
                if not isinstance(old, str) or not old or self.files[path].count(old) != 1:
                    raise ValueError("Expected a single matching text span")
                text = self.files[path].replace(old, new)
            elif name != "write_file":
                raise ValueError("Unknown tool")
            edited = {**self.files, path: text}
        validate_tree(edited)
        self.files = edited
        return "Saved"
