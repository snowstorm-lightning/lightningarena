"""Evaluation-only projection of public OpenAI HumanEval records."""

import ast
import re

from lightningarena.data.mbpp import _contract, _literal, _parse


def _suite(test):
    module = _parse(test)
    if len(module) == 2:
        match module[0]:
            case ast.Assign(targets=[ast.Name(id="METADATA")], value=ast.Dict() as data):
                _literal(data)
                module = module[1:]
    if len(module) != 1 or not isinstance(module[0], ast.FunctionDef):
        raise ValueError("Unsupported test module")
    check = module[0]
    args = check.args
    if (
        check.name != "check"
        or check.decorator_list
        or args.posonlyargs
        or args.kwonlyargs
        or args.kwarg
        or args.vararg
        or args.defaults
        or len(args.args) != 1
        or args.args[0].arg != "candidate"
    ):
        raise ValueError("Unsupported check contract")
    return check.body


def normalize(row: dict) -> dict:
    """Keep the complete benchmark split out of training, including unsupported items."""
    if not isinstance(row, dict):
        raise ValueError("Invalid HumanEval record")
    source_id = row.get("task_id")
    prompt = row.get("prompt")
    answer = row.get("canonical_solution", "")
    uses = row.get("allowed_uses", ("evaluate", "external_model"))
    if (
        not isinstance(source_id, str)
        or not re.fullmatch("HumanEval/[0-9]{1,16}", source_id)
        or not isinstance(prompt, str)
        or not prompt.strip()
        or not isinstance(answer, str)
        or not isinstance(uses, list | tuple)
    ):
        raise ValueError("Invalid HumanEval record")
    key = f"humaneval-{int(source_id.split('/')[1])}"
    record = {
        "id": key,
        "group_id": key,
        "source_id": source_id,
        "split": "test",
        "allowed_uses": [u for u in ("evaluate", "external_model") if u in uses],
        "instruction": prompt,
        "solution": prompt + answer if answer.strip() else "",
        "interface": "function",
        "signature": "",
        "starter": "",
        "samples": [],
        "checks": [],
    }
    name = row.get("entry_point")
    if not isinstance(name, str) or not name.isidentifier():
        return record
    try:
        # Derive the public callable from the prompt alone. The original test
        # module and canonical solution are never imported or executed here.
        signature, checks = _contract(
            prompt, _suite(row.get("test")), entry_point=name, alias="candidate"
        )
    except (ValueError, SyntaxError, OverflowError, RecursionError):
        return record
    record.update(signature=signature, starter=signature + ":\n    pass\n", checks=checks)
    return record
