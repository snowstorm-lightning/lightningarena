"""Operator commands for trusted local data. Never echo raw rows or grader inputs."""

import asyncio
from collections import Counter
from itertools import islice
from pathlib import Path

from lightningarena import __version__, repository
from lightningarena.core import canonical
from lightningarena.data import lineage, measure
from lightningarena.data.dataset import Dataset, ingest, publish, verify_references
from lightningarena.data.export import export_sft
from lightningarena.data.records import SPLITS, USES
from lightningarena.data.sources import Source
from lightningarena.trajectories import reevaluate


def _info(dataset):
    return {"path": str(dataset.path), **dataset.manifest}


def _import(args):
    split = args.split
    location, revision = args.location, args.revision
    if args.limit is not None and args.limit < 1:
        raise ValueError("Expected positive limit")
    if args.provider == "oj":
        if (
            location
            or args.adapter != "arena"
            or any((revision, args.file, args.subset, args.sha256))
        ):
            raise ValueError("OJ uses the built-in seed snapshot")
        from backend.scripts.arena_catalog import rows as seeds

        location, revision = "seed-catalog", __version__
        split = split or "regression"
        rows = seeds(args.interface)
    else:
        if not location:
            raise ValueError("Specify a source location")
        if args.provider != "local" and not split:
            raise ValueError("Specify the source split explicitly")
        rows = Source(
            args.provider,
            location,
            revision=revision,
            subset=args.subset,
            split=split or "train",
            file=args.file,
            sha256=args.sha256,
            mode=args.mode,
        ).rows()
    result = ingest(
        args.name,
        islice(rows, args.limit),
        provider=args.provider,
        location=location,
        revision=revision,
        file=args.file,
        subset=args.subset,
        split=split,
        allowed_uses=args.allow,
        license=args.license,
        adapter=args.adapter,
        root=args.root,
    )
    print(canonical(_info(result)))
    return 0


async def _validate(args):
    dataset = Dataset(args.path)
    counts = Counter()
    if args.verify:
        async for _, check in verify_references(dataset.examples(), args.jobs):
            counts[check["verification"]] += 1
    else:
        counts.update(check["verification"] for _, check in dataset.entries())
    print(canonical({"dataset": dataset.ref.to_dict(), "rechecked": args.verify, "counts": counts}))
    return int(counts["failed"] != 0)


async def _recheck(args):
    dataset = Dataset(args.release)
    example = dataset.get(args.id)
    evaluation = await reevaluate(args.run, task=example.task(), evaluator=example.evaluator())
    print(canonical({"verdict": evaluation.verdict, "candidate": evaluation.candidate_digest}))
    return int(evaluation.verdict != "ac")


def _execute(args):
    if args.operation == "import":
        return _import(args)
    if args.operation == "list":
        result = [_info(ds) for ds in Dataset.list(args.root)]
    elif args.operation == "inspect":
        result = _info(Dataset(args.path))
    elif args.operation == "validate":
        return asyncio.run(_validate(args))
    elif args.operation == "recheck":
        return asyncio.run(_recheck(args))
    elif args.operation == "publish":
        result = _info(
            asyncio.run(
                publish(
                    args.name,
                    args.version,
                    args.imports,
                    verify=args.verify,
                    jobs=args.jobs,
                    root=args.root,
                )
            )
        )
    elif args.operation == "export":
        result = export_sft(
            args.release,
            args.destination,
            allow_unverified=args.allow_unverified,
            format=args.format,
            shard_size=args.shard_size,
            runs=args.run,
            kind=args.kind,
            step=args.step,
        )
    else:
        raise ValueError("Unknown dataset command")
    print(canonical(result))
    return 0


def add_parser(subparsers):
    command = subparsers.add_parser(
        "data", help="Import, verify, release and measure programming data"
    )
    command.set_defaults(handler=_execute)
    sub = command.add_subparsers(dest="operation", required=True)
    source = sub.add_parser(
        "import", help="Import an explicitly authorized source to private storage"
    )
    source.add_argument("name")
    source.add_argument("location", nargs="?", default="")
    source.add_argument(
        "--provider",
        default="local",
        choices=["oj", "local", "huggingface", "modelscope", "github", "github-release"],
    )
    source.add_argument(
        "--interface", choices=["function", "stdio"], default="function", help="OJ only"
    )
    source.add_argument(
        "--adapter", choices=["arena", "mbpp", "humaneval", "codecontests"], default="arena"
    )
    for field in ("revision", "subset", "file", "sha256", "license"):
        source.add_argument("--" + field, default="")
    source.add_argument("--mode", choices=["cached", "stream", "offline"], default="cached")
    source.add_argument("--split", choices=SPLITS)
    source.add_argument(
        "--allow", choices=USES, nargs="+", default=[], help="Explicit approved uses"
    )
    source.add_argument("--limit", type=int)
    listing = sub.add_parser("list", help="List local collections")
    sub.add_parser("inspect", help="Show release metadata").add_argument("path", type=Path)
    validate = sub.add_parser(
        "validate", help="Validate a collection, optionally recheck references"
    )
    validate.add_argument("path", type=Path)
    release = sub.add_parser("publish", help="Publish an immutable local release")
    release.add_argument("name")
    release.add_argument("version")
    release.add_argument("imports", type=Path, nargs="+")
    for p in (source, listing, release):
        p.add_argument("--root", type=Path, help="Data root, defaults to ARENA_DATA_HOME")
    for p in (validate, release):
        p.add_argument("--jobs", type=int, default=1, help="Maximum concurrent reference checks")
        p.add_argument("--verify", action="store_true", help="Check reference solutions in Docker")
    export = sub.add_parser("export", help="Export explicitly approved train records for SFT")
    export.add_argument("release", type=Path)
    export.add_argument("destination", type=Path)
    export.add_argument("--allow-unverified", action="store_true")
    export.add_argument("--format", choices=["jsonl", "parquet"], default="jsonl")
    export.add_argument("--shard-size", type=int, default=1000)
    export.add_argument(
        "--run", action="append", type=Path, default=[], help="Trusted episode directory"
    )
    export.add_argument("--kind", choices=["solution", "tool_call", "repair"], default="solution")
    export.add_argument("--step", type=int, help="Reviewed tool action to supervise")
    recheck = sub.add_parser("recheck", help="Re-evaluate a frozen candidate on a trusted release")
    recheck.add_argument("release", type=Path)
    recheck.add_argument("id")
    recheck.add_argument("run", type=Path)
    for module in (measure, lineage, repository):
        module.add_parser(sub)
