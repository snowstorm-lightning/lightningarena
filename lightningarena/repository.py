"""Import reviewed GitHub repairs as bounded offline Python repository tasks."""

import asyncio
import hashlib
import json
import re
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx

from lightningarena.core import InvalidTaskError, canonical, digest
from lightningarena.evaluation.algorithm import Case
from lightningarena.evaluation.independent import Evaluation, Evaluator
from lightningarena.runtime.async_docker import Runtime
from lightningarena.runtime.docker import DEFAULT_IMAGE
from lightningarena.tasks import Task, checked_path, git_tree, load_task
from lightningarena.workspaces import Candidate, apply_patch, freeze, validate_tree


def _require(condition, message="Invalid repository metadata"):
    if not condition:
        raise InvalidTaskError(message)


def _read(root, filename, limit):
    path = root
    for part in checked_path(filename).split("/"):
        path = path / part
        _require(not path.is_symlink(), "Snapshot links are forbidden")
    _require(path.is_file() and path.stat().st_size <= limit, "Missing or oversized file")
    return path.read_bytes()


def _github(url, limit):
    """Only fetch the pinned, publicly readable files selected by the curator."""
    try:
        with httpx.stream("GET", url, timeout=20, follow_redirects=False, trust_env=False) as res:
            res.raise_for_status()
            payload = bytearray()
            for chunk in res.iter_bytes():
                _require(len(payload) + len(chunk) <= limit, "GitHub response too large")
                payload.extend(chunk)
            return bytes(payload)
    except httpx.HTTPError:
        raise InvalidTaskError("Cannot read GitHub snapshot") from None


def _snapshot(root, spec, github, *, prepare=False):
    repo = spec["repository"]
    _require(re.fullmatch(r"[A-Za-z0-9_-]+/[A-Za-z0-9_-][A-Za-z0-9_.-]*", repo))
    for key in ("issue", "pull_request"):
        _require(isinstance(spec[key], int) and not isinstance(spec[key], bool) and spec[key] > 0)
    if prepare:
        for key in ("files", "changes"):
            names = spec[key]
            _require(isinstance(names, list) and len(set(names)) == len(names))
            spec[key] = dict.fromkeys(names)
    files, changes = spec["files"], spec["changes"]
    _require(isinstance(files, dict) and isinstance(changes, dict))
    _require(0 < len(files) <= 64 and changes and changes.keys() <= files.keys())
    for name in files:
        _require(checked_path(name).endswith(".py"))
    _module(spec["entrypoint"], files)
    test = _module(spec["test_module"], files)
    submit = spec["submit"]
    _require(isinstance(submit, list) and len(set(submit)) == len(submit))
    _require(changes.keys() <= set(submit) <= files.keys() and test not in submit)
    if github:
        issue_url = f"https://api.github.com/repos/{repo}/issues/{spec['issue']}"
        issue = json.loads(_github(issue_url, 1 << 20))
        _require(
            "pull_request" not in issue
            and issue["number"] == spec["issue"]
            and issue["html_url"] == f"https://github.com/{repo}/issues/{spec['issue']}",
            "Issue does not match the reviewed repository",
        )
        pr_url = f"https://api.github.com/repos/{repo}/pulls/{spec['pull_request']}"
        pr = json.loads(_github(pr_url, 1 << 20))
        _require(
            pr["merged"] is True
            and pr["number"] == spec["pull_request"]
            and pr["base"]["repo"]["full_name"] == repo,
            "Expected a merged PR in the reviewed repository",
        )
        for label in ("base", "head"):
            key = f"{label}_commit"
            sha = pr[label]["sha"]
            if prepare:
                spec.setdefault(key, sha)
            _require(spec[key] == sha, "PR does not match reviewed commits")
    for key in ("base_commit", "head_commit"):
        _require(re.fullmatch("[a-f0-9]{40}", spec[key]))
    _require(spec["base_commit"] != spec["head_commit"])

    def read_files(label, hashes):
        commit = spec[f"{label}_commit"]
        tree = {}
        size = 0
        for path in hashes:
            if github:
                raw = _github(f"https://raw.githubusercontent.com/{repo}/{commit}/{path}", 131072)
            else:
                raw = _read(root, f"{label}/{path}", 131072)
            size += len(raw)
            _require(size <= 1048576, "Snapshot too large")
            checksum = hashlib.sha256(raw).hexdigest()
            if prepare:
                hashes[path] = checksum
            _require(hashes[path] == checksum, "File checksum mismatch")
            tree[path] = raw.decode()
        validate_tree(tree)
        return tree

    base, fixed = read_files("base", files), read_files("head", changes)
    _require(all(base[p] != text for p, text in fixed.items()), "Unchanged repair file")
    validate_tree(base | fixed)
    return base, fixed


def _module(name, files):
    _require(re.fullmatch(r"[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*", name))
    path = name.replace(".", "/") + ".py"
    _require(path in files, "Module missing from snapshot")
    return path


def _cases(checks):
    result = []
    for category in ("goal", "regression"):
        group = checks[category]
        _require(isinstance(group, list) and 1 <= len(group) <= 32)
        for row in group:
            for key in ("input", "output"):
                _require(isinstance(row[key], str) and len(row[key].encode()) <= 65536)
            result.append(Case(row["input"], row["output"], True))
    _require(len({c.input for c in result}) == len(result), "Duplicate check")
    return tuple(result)


def _source(manifest, github, *, prepare=False):
    raw = _read(manifest.parent, manifest.name, 1 << 20)
    spec = json.loads(raw)
    _require(spec["allow_evaluation"] is True, "Missing evaluation authorization")
    for key in ("license", "instructions", "version", "id"):
        _require(isinstance(spec[key], str) and spec[key].strip())
    _require(re.fullmatch("[a-z0-9_-]{1,128}", spec["id"]))
    _cases(spec["checks"])
    base, fixed = _snapshot(manifest.parent, spec, github, prepare=prepare)
    return spec, base, fixed, hashlib.sha256(raw).hexdigest()


def _write_tree(directory, files):
    for path, text in files.items():
        file = directory / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(text.encode())


def prepare_repository(specification, destination) -> Path:
    """Pin a curated GitHub selection for inspection and subsequent offline import."""
    with _stage(destination) as stage:
        spec, base, fixed, _ = _source(Path(specification), github=True, prepare=True)
        manifest = canonical(spec).encode()
        _require(len(manifest) <= 1 << 20, "Manifest too large")
        _write_tree(stage / "base", base)
        _write_tree(stage / "head", fixed)
        (stage / "manifest.json").write_bytes(manifest)
    return Path(destination) / "manifest.json"


def _build(manifest, stage, github):
    spec, base, fixed, source_hash = _source(manifest, github)
    public = stage / "public"
    _write_tree(public / "workspace", base)
    metadata = {
        "id": spec["id"],
        "version": spec["version"],
        "kind": "repository",
        "language": "python",
        "instructions": spec["instructions"],
        "base_commit": spec["base_commit"],
        "base_tree": git_tree(base),
        "files": sorted(base),
        "submit": sorted(spec["submit"]),
        "commands.test": ["python", "-B", "-m", "unittest", "-v", spec["test_module"]],
    }
    (public / "task.toml").write_text(
        "".join(f"{key} = {canonical(value)}\n" for key, value in metadata.items()),
        encoding="utf-8",
    )
    task = load_task(public)
    reference = freeze(task, base | fixed)
    _require(reference.restore(task) == base | fixed, "Reference patch mismatch")
    assessment = {
        "task_digest": task.fingerprint,
        "reference_patch": reference.patch,
        "entrypoint": spec["entrypoint"],
        "checks": spec["checks"],
        "source": {
            k: spec[k]
            for k in (
                "repository",
                "issue",
                "pull_request",
                "base_commit",
                "head_commit",
                "license",
            )
        },
        "source_sha256": source_hash,
    }
    private = stage / "private"
    private.mkdir(mode=0o700)
    (private / "assessment.json").write_text(canonical(assessment), encoding="utf-8")
    (private / "digest").write_text(digest(assessment), encoding="ascii")
    return task


@contextmanager
def _stage(destination):
    destination = Path(destination)
    if destination.is_symlink() or destination.exists():
        raise FileExistsError("Repository destination already exists")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination.parent) as stage:
        try:
            yield Path(stage)
        except InvalidTaskError:
            raise
        except (KeyError, TypeError, ValueError, RecursionError):
            raise InvalidTaskError("Invalid repository manifest or snapshot") from None
        Path(stage).rename(destination)


def import_repository(manifest, destination, *, github=False) -> Task:
    """Stage a reviewed manifest. Never run or check out repository code on the host."""
    with _stage(destination) as stage:
        return _build(Path(manifest), stage, github)


def _run_module(session, files, module, stdin, time_ms):
    # The controller retains the comparisons, reference patch and all other cases.
    session.populate({**{k: text.encode() for k, text in files.items()}, "stdin": stdin.encode()})
    return session.run(["sh", "-c", 'exec python -B -m "$1" < stdin', "arena", module], time_ms)


class RepositoryEvaluator(Evaluator):
    """Check each repository behavior in a fresh container, comparing stdout outside it."""

    def __init__(self, task, entrypoint, checks, *, image=DEFAULT_IMAGE):
        _require(task.kind == "repository")
        _module(entrypoint, dict(task.files))
        super().__init__(
            task,
            runtime=Runtime(image, role="evaluation"),
            version="repository-stdio-v1",
            cases=_cases(checks),
        )
        self._entrypoint = entrypoint
        self._goal_count = len(checks["goal"])
        self.checks_digest = digest([entrypoint, checks])

    async def _verdicts(self, candidate):
        results = []
        try:
            files = candidate.restore(self.task)
            async with asyncio.timeout(self.seconds):
                for case in self._cases:
                    result = await self.runtime.once(
                        _run_module, files, self._entrypoint, case.input, self.time_ms
                    )
                    if result.timed_out:
                        results.append("tle")
                    elif result.exit_code or result.truncated:
                        results.append("re")
                    elif result.output.rstrip("\n") != case.output.rstrip("\n"):
                        results.append("wa")
                    else:
                        results.append("ac")
            return results
        finally:
            await self.runtime.close()

    async def evaluate(self, candidate: Candidate) -> Evaluation:
        verdicts = await self._verdicts(candidate)
        verdict = next((v for v in verdicts if v != "ac"), "ac")
        return Evaluation(verdict, self.version, self.checks_digest, candidate.sha256)

    async def verify(self, reference):
        before = await self._verdicts(freeze(self.task, dict(self.task.files)))
        after = await self.evaluate(reference)
        return (
            all(v in {"wa", "re"} for v in before[: self._goal_count])
            and all(v == "ac" for v in before[self._goal_count :])
            and after.verdict == "ac"
        )


def _load(directory, image):
    root = Path(directory)
    _require(not (root / "public").is_symlink())
    task = load_task(root / "public")
    _require(task.kind == "repository")
    validate_tree(dict(task.files))
    try:
        private = json.loads(_read(root, "private/assessment.json", 4 << 20))
        _require(digest(private).encode() == _read(root, "private/digest", 64))
        _require(task.fingerprint == private["task_digest"], "Mismatched assessment")
        evaluator = RepositoryEvaluator(task, private["entrypoint"], private["checks"], image=image)
        fixed = apply_patch(dict(task.files), private["reference_patch"], task.accepts)
        return task, evaluator, freeze(task, fixed)
    except (KeyError, TypeError, ValueError, RecursionError):
        raise InvalidTaskError("Invalid assessment") from None


def load_repository(directory, *, image=DEFAULT_IMAGE) -> tuple[Task, RepositoryEvaluator]:
    """Return only the public task and its independent evaluator to the trusted runner."""
    task, evaluator, _ = _load(directory, image)
    return task, evaluator


async def verify_repository(directory, *, image=DEFAULT_IMAGE) -> dict:
    """Check reproducibility and regression behavior without emitting private details."""
    task, evaluator, reference = _load(directory, image)
    return {
        "task_digest": task.fingerprint,
        "verified": await evaluator.verify(reference),
        "evaluator": evaluator.version,
        "checks_digest": evaluator.checks_digest,
        "image": evaluator.runtime.image,
    }


def _handler(args):
    if args.repository_action == "prepare":
        manifest = prepare_repository(args.specification, args.destination)
        print(canonical({"manifest": str(manifest), "status": "pending_review"}))
        return 0
    if args.repository_action == "verify":
        result = asyncio.run(verify_repository(args.destination, image=args.image))
        print(canonical(result))
        return int(not result["verified"])
    task = import_repository(args.manifest, args.destination, github=args.github)
    print(canonical({"id": task.id, "task_digest": task.fingerprint, "status": "unverified"}))
    return 0


def add_parser(subparsers):
    parser = subparsers.add_parser("repository", help="Import a reviewed offline Python repair")
    parser.set_defaults(handler=_handler)
    commands = parser.add_subparsers(dest="repository_action", required=True)
    prepare = commands.add_parser("prepare", help="Pin selected public GitHub files for review")
    prepare.add_argument("specification", type=Path)
    prepare.add_argument("destination", type=Path)
    create = commands.add_parser("import")
    create.add_argument("manifest", type=Path)
    create.add_argument("destination", type=Path)
    create.add_argument("--github", action="store_true", help="Fetch pinned GitHub files")
    verify = commands.add_parser("verify")
    verify.add_argument("destination", type=Path)
    verify.add_argument("--image", default=DEFAULT_IMAGE, help="Trusted local judge image")
