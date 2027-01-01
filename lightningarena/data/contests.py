"""Read CodeContests records for Arena's Python 3 standard I/O interface."""

from lightningarena.core import digest

_SOURCES = {
    0: "UNKNOWN_SOURCE",
    1: "CODECHEF",
    2: "CODEFORCES",
    3: "HACKEREARTH",
    4: "CODEJAM",
    6: "ATCODER",
    7: "AIZU",
}


def _pairs(items, left, right):
    # A repeated protobuf message may be materialized as two parallel Arrow lists.
    if isinstance(items, dict):
        a, b = items.get(left), items.get(right)
        if isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
            yield from zip(a, b, strict=True)
            return
    elif isinstance(items, list):
        for item in items:
            if not isinstance(item, dict) or left not in item or right not in item:
                raise ValueError("Incomplete contest record")
            yield item[left], item[right]
        return
    raise ValueError("Invalid contest columns")


def _fits(value, size=131072):
    return isinstance(value, str) and "\0" not in value and len(value.encode()) <= size


def _tests(row):
    seen = {}
    samples, checks = [], []
    for field in ("public_tests", "private_tests", "generated_tests"):
        view = samples if field == "public_tests" else checks
        for given, expected in _pairs(row.get(field, []), "input", "output"):
            if not _fits(given) or not _fits(expected, 65536):
                raise ValueError("Unsupported contest case")
            if given in seen:
                if seen[given] != expected:
                    raise ValueError("Conflicting contest expectations")
                continue
            if len(view) >= 1024:
                raise ValueError("Too many contest cases")
            seen[given] = expected
            view.append({"input": given, "output": expected})
    return samples, checks


def normalize(row: dict) -> dict:
    """Import one reviewed Python stdio task. Source status never grants verification."""
    if not isinstance(row, dict):
        raise ValueError("Expected a CodeContests record")
    name, source, description = row.get("name"), row.get("source", 0), row.get("description")
    if isinstance(source, int) and not isinstance(source, bool):
        source = _SOURCES.get(source)
    if (
        source not in _SOURCES.values()
        or not _fits(name)
        or not name.strip()
        or not name.strip().isprintable()
        or not _fits(description)
        or not description.strip()
    ):
        raise ValueError("Invalid contest identity or description")
    identity = f"{source}:{name.strip()}"
    key = f"codecontests-{digest(identity)}"
    record = {
        "id": key,
        "group_id": key,
        "source_id": identity,
        "interface": "stdio",
        "instruction": description,
        "solution": "",
        "samples": [],
        "checks": [],
    }
    for field in ("allowed_uses", "split"):
        if field in row:
            record[field] = row[field]
    if row.get("input_file") or row.get("output_file"):
        return record
    # Do not use incorrect_solutions, or Python 2 (language 1).
    for language, code in _pairs(row.get("solutions", []), "language", "solution"):
        python3 = (isinstance(language, int) and language == 3) or language == "PYTHON3"
        if python3 and _fits(code) and code.strip():
            record["solution"] = code
            break
    try:
        record["samples"], record["checks"] = _tests(row)
    except ValueError:
        # Partial extraction could give a false positive during verification.
        pass
    return record
