"""Read MBPP source text as data. Never import, compile for execution or run the tests."""

import ast
import json
import re
import warnings


def _parse(text: str) -> list[ast.stmt]:
    if not isinstance(text, str) or len(text) > 131072:
        raise ValueError("Unsupported Python source")
    # Parser warnings can echo portions of an imported test into the log.
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", SyntaxWarning)
        warnings.simplefilter("ignore", DeprecationWarning)
        return ast.parse(text).body


def _literal(node):
    # Accept only Python literals with lossless JSON round trips. Tuples, sets,
    # non-string keys, duplicate keys, expressions and nested calls are excluded.
    if isinstance(node, ast.List):
        return [_literal(item) for item in node.elts]
    if isinstance(node, ast.Dict):
        result = {}
        for key, value in zip(node.keys, node.values, strict=True):
            if not isinstance(key, ast.Constant) or not isinstance(key.value, str):
                raise ValueError("Unsupported key")
            if key.value in result:
                raise ValueError("Duplicate key")
            result[key.value] = _literal(value)
        return result
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.UAdd | ast.USub):
        if isinstance(node.operand, ast.Constant) and type(node.operand.value) in (int, float):
            return -node.operand.value if isinstance(node.op, ast.USub) else node.operand.value
    if isinstance(node, ast.Constant) and type(node.value) in (str, int, float, bool, type(None)):
        return node.value
    raise ValueError("Not a literal")


def _case(test):
    match [test] if isinstance(test, ast.Assert) else _parse(test):
        case [
            ast.Assert(
                test=ast.Compare(
                    left=ast.Call(func=ast.Name(id=name), args=args, keywords=[]),
                    ops=[ast.Eq()],
                    comparators=[expected],
                )
            )
        ]:
            values = [_literal(arg) for arg in args]
            stdin = "\n".join(json.dumps(v, allow_nan=False) for v in values)
            output = json.dumps(_literal(expected), allow_nan=False)
            return name, values, {"input": stdin, "output": output}
        case _:
            raise ValueError("Unsupported assertion")


def _contract(source, tests, *, entry_point=None, alias=None):
    """Convert one complete suite. HumanEval calls the entry point via an alias."""
    if not 0 < len(tests) <= 256:
        raise ValueError("Unsupported suite size")
    cases = [_case(test) for test in tests]
    name = entry_point or cases[0][0]
    functions = [f for f in _parse(source) if isinstance(f, ast.FunctionDef) and f.name == name]
    if len(functions) != 1 or not name.isascii():
        raise ValueError("Missing or ambiguous entry point")
    args = functions[0].args
    params = [arg.arg for arg in args.posonlyargs + args.args]
    if (
        args.kwonlyargs
        or args.vararg
        or args.kwarg
        or any(not p.isascii() or p in {"self", "cls"} for p in params)
    ):
        raise ValueError("Unsupported parameters")
    distinct = {}
    for function, values, case in cases:
        if function != (alias or name) or len(values) != len(params):
            raise ValueError("Inconsistent call")
        # The OJ adapter also accepts named calls and {"args": [...]}.
        # Reject ambiguous single-dict arguments rather than unpacking them.
        if len(values) == 1 and isinstance(values[0], dict):
            if params[0] in values[0] or "args" in values[0]:
                raise ValueError("Ambiguous dictionary parameter")
        previous = distinct.setdefault(case["input"], case)
        if previous != case:
            raise ValueError("Inconsistent expectations")
    return f"def {name}({', '.join(params)})", list(distinct.values())


def normalize(row: dict) -> dict:
    """Normalize full/sanitized MBPP. Unsupported tasks remain unverified examples."""
    if not isinstance(row, dict):
        raise ValueError("Invalid MBPP record")
    key = str(row.get("task_id", ""))
    prompt = row.get("text") or row.get("prompt")
    source = row.get("code")
    if (
        not re.fullmatch("[0-9]{1,16}", key)
        or not isinstance(prompt, str)
        or not prompt.strip()
        or not isinstance(source, str)
    ):
        raise ValueError("Invalid MBPP record")
    record = {
        "id": f"mbpp-{key}",
        "instruction": prompt,
        "solution": source,
        "interface": "function",
        "signature": "",
        "starter": "",
        "samples": [],
        "checks": [],
    }
    for field in ("group_id", "split", "allowed_uses"):
        if field in row:
            record[field] = row[field]
    tests = row.get("test_list")
    challenge = row.get("challenge_test_list") or []
    if (
        not isinstance(tests, list)
        or not tests
        or not isinstance(challenge, list)
        or len(tests) + len(challenge) > 256
        or row.get("test_setup_code")
        or row.get("test_imports")
    ):
        return record
    try:
        signature, samples = _contract(source, tests + challenge)
    except (ValueError, SyntaxError, OverflowError, RecursionError):
        return record

    record.update(
        signature=signature,
        starter=signature + ":\n    pass\n",
        samples=samples[:1],
        checks=samples[1:],
    )
    return record
