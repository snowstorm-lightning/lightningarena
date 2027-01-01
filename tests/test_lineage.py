import argparse
import json

import pytest

from lightningarena.data.lineage import (
    ObjectRef,
    Relation,
    add_parser,
    merge_relations,
    read_relations,
)

PLAN = ObjectRef("lab", "experiment", "study", "1")
RUN = ObjectRef("mind", "training_run", "run-1", "1")
V1 = ObjectRef("arena", "dataset", "python", "1")
V2 = ObjectRef("arena", "dataset", "python", "2", "a" * 64)
PLANNED = Relation("planned_input", PLAN, V1, "lab")
ACTUAL = Relation("used_dataset", RUN, V2, "mind")


def test_stable_ids_and_append_only_correction(tmp_path):
    path = tmp_path / "relations.jsonl"
    assert Relation.from_dict(ACTUAL.to_dict()) == ACTUAL
    assert "digest" not in V1.to_dict()
    assert V2.to_dict()["digest"] == "a" * 64
    assert merge_relations(path, [PLANNED, ACTUAL, ACTUAL]) == 2
    original = path.read_bytes()
    corrected = Relation("used_dataset", RUN, V1, "mind", supersedes=ACTUAL.id)
    assert merge_relations(path, [corrected], producer="mind") == 1
    assert path.read_bytes().startswith(original)
    assert merge_relations(path, [ACTUAL, corrected]) == 0
    assert read_relations(path) == [PLANNED, corrected]
    assert read_relations(path, history=True) == [PLANNED, ACTUAL, corrected]
    assert merge_relations(tmp_path / "new.jsonl", [corrected, ACTUAL]) == 2


@pytest.mark.parametrize(
    ("kind", "source", "target", "owner"),
    [
        ("planned_input", PLAN, V1, "mind"),
        ("used_dataset", PLAN, V1, "lab"),
        ("used_dataset", RUN, PLAN, "mind"),
        ("derived_from", V1, V1, "arena"),
        ("candidate_ref", V1, V2, "arena"),
        (
            "derived_from",
            ObjectRef("arena", "evaluation", "e", "1"),
            ObjectRef("arena", "candidate", "c", "1"),
            "arena",
        ),
    ],
)
def test_relation_authority(kind, source, target, owner):
    with pytest.raises(ValueError):
        Relation(kind, source, target, owner)


def test_invalid_batches_cannot_partially_replace_index(tmp_path):
    path = tmp_path / "index.jsonl"
    merge_relations(path, [ACTUAL])
    original = path.read_bytes()
    fork = ObjectRef("arena", "dataset", "python", "3")
    conflict = ObjectRef("arena", "dataset", "python", "2", "b" * 64)
    for bad in [
        [Relation("used_dataset", RUN, V1, "mind", supersedes="0" * 64)],
        [Relation("planned_input", PLAN, V2, "lab", supersedes=ACTUAL.id)],
        [Relation("planned_input", PLAN, conflict, "lab")],
        [
            Relation("used_dataset", RUN, V1, "mind", supersedes=ACTUAL.id),
            Relation("used_dataset", RUN, fork, "mind", supersedes=ACTUAL.id),
        ],
    ]:
        with pytest.raises(ValueError):
            merge_relations(path, [PLANNED, *bad])
        assert path.read_bytes() == original
    with pytest.raises(ValueError):
        merge_relations(path, [ACTUAL], producer="arena")
    with pytest.raises(ValueError):
        Relation.from_dict({**ACTUAL.to_dict(), "id": "f" * 64})
    path.write_bytes(original + b"{}\n")
    with pytest.raises(ValueError, match="line 2"):
        merge_relations(path, [PLANNED])
    assert path.read_bytes() == original + b"{}\n"


def test_derived_from_snapshot_and_writer_lock(tmp_path):
    path = tmp_path / "relations.jsonl"
    raw = ObjectRef("arena", "raw_record", "local-001", "1")
    derived = Relation("derived_from", V1, raw, "arena")
    assert merge_relations(path, [derived], producer="arena") == 1
    assert read_relations(path) == [derived]
    lock = tmp_path / ".relations.jsonl.lock"
    lock.touch()
    with pytest.raises(FileExistsError):
        merge_relations(path, [ACTUAL])
    assert lock.exists()
    assert read_relations(path) == [derived]


@pytest.mark.parametrize(
    "bad",
    [
        {"schema_version": "2.0"},
        {"target": {**V2.to_dict(), "digest": "invalid"}},
        {"source": {**RUN.to_dict(), "version": 1}},
        {"target": {**V2.to_dict(), "content": "unexpected"}},
    ],
)
def test_malformed_references_and_versions(bad):
    with pytest.raises(ValueError):
        Relation.from_dict({**ACTUAL.to_dict(), **bad})


def test_cli_roundtrip(tmp_path, capsys):
    parser = argparse.ArgumentParser()
    add_parser(parser.add_subparsers())
    index = str(tmp_path / "index.jsonl")
    source = tmp_path / "snapshot.jsonl"
    source.write_text(json.dumps(ACTUAL.to_dict()) + "\n")

    def cli(*argv):
        args = parser.parse_args(["relations", *argv])
        assert args.handler(args) == 0
        return capsys.readouterr().out

    assert json.loads(cli("merge", index, str(source), "--producer", "mind")) == {"added": 1}
    assert json.loads(cli("merge", index, str(source), "--producer", "mind")) == {"added": 0}
    assert (
        json.loads(cli("query", index, "--source", RUN.id, "--target", V2.id)) == ACTUAL.to_dict()
    )
    assert cli("query", index, "--type", "planned_input") == ""
