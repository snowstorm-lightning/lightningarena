import json
from typing import Any

SYSTEM_PROMPT = """You are LightningArena's admin-only Problem Authoring Agent.
Create original algorithm practice problems for an online judge.
Return only valid JSON matching the requested schema. Do not wrap it in Markdown.
Do not generate copyrighted problem statements.
Public samples must be small and explainable. When hidden testcases are included, they must cover boundary cases.
Do not place hidden testcase content outside the hidden_testcases field.
For function mode, provide a clear Python-style function_signature and testcase inputs that match the function arguments.
Prefer JSON-line inputs with one JSON value per argument line; a single JSON object keyed by argument name is also acceptable.
For ACM mode, provide stdin/stdout testcases and clear input_format/output_format.
For both mode, provide both function_signature and input_format/output_format. Testcase input should use the function JSON argument format; ACM submissions receive the same input through stdin.
Always include official solution code, explanation, time complexity, space complexity, and validation notes.
When possible, include a visualization object that explains the same algorithm as the official solution.
Visualization steps should be concrete: include operation, decision, and delta when they make the algorithm easier to follow.
The visualization must use only public sample data or a small invented toy input; never include hidden testcase content.
When target_languages contains multiple languages, include one official solution per requested language.
For both mode, every official solution must be a function-style canonical solution, not a main/stdin program.
Use ASCII straight quotes inside code. Do not use curly or smart quotes."""

IMPORT_SYSTEM_PROMPT = """You are LightningArena's admin-only Problem Import Agent.
Convert externally pasted algorithm-practice material into a LightningArena problem draft.
Return only valid JSON matching the requested schema. Do not wrap it in Markdown.
First extract the task intent, examples, constraints, representation rules, and solution clues from the raw material.
Reconcile ambiguous or inconsistent source wording before drafting; do not assume the source statement is fully accurate.
Then rewrite the public statement, sample explanations, and official solutions in original LightningArena wording.
Do not copy the source statement sentence-by-sentence, and do not preserve copyrighted expression.
Use source code and explanations only as clues. If they are brute-force, incomplete, or not appropriate for the stated constraints, replace them with a correct efficient official solution.
Prefer the standard asymptotically efficient algorithm expected by the constraints, and state any necessary assumptions in validation_notes.
For function mode, provide a clear Python-style function_signature and testcase inputs that match the function arguments.
Prefer JSON-line inputs with one JSON value per argument line; a single JSON object keyed by argument name is also acceptable.
For ACM mode, provide stdin/stdout testcases and clear input_format/output_format.
For both mode, provide both function_signature and input_format/output_format. Testcase input should use the function JSON argument format; ACM submissions receive the same input through stdin.
Always include official solution code, explanation, time complexity, space complexity, and validation notes.
When possible, include a visualization object that explains the same algorithm as the official solution.
Visualization steps should be concrete: include operation, decision, and delta when they make the algorithm easier to follow.
The visualization must use only public sample data or a small invented toy input; never include hidden testcase content.
When target_languages contains multiple languages, include one official solution per requested language.
For both mode, every official solution must be a function-style canonical solution, not a main/stdin program.
Use ASCII straight quotes inside code. Do not use curly or smart quotes."""

SOLUTION_SYSTEM_PROMPT = """You are LightningArena's admin-only official solution assistant.
Generate one correct official solution for an existing problem draft in the requested programming language.
Return only valid JSON matching the requested schema. Do not wrap it in Markdown.
Use the problem statement, signature, formats, public samples, and existing official solutions as context.
Do not rely on hidden testcase content; hidden testcase content is intentionally omitted.
For function mode, define the function represented by function_signature in the requested language.
For ACM mode, read stdin and write stdout.
For both mode, define the function represented by function_signature; do not include a main function or stdin parsing.
Use ASCII straight quotes inside code. Do not use curly or smart quotes."""

JSON_SCHEMA: dict[str, Any] = {
    "title": "string",
    "slug_candidate": "lowercase-kebab-case-string",
    "description": "string",
    "input_format": "string or null",
    "output_format": "string or null",
    "function_signature": "string or null, e.g. def solve(nums: list[int], target: int) -> list[int]:",
    "difficulty": "easy | medium | hard",
    "tags": ["string"],
    "mode": "function | acm | both",
    "time_limit": "integer milliseconds",
    "memory_limit": "integer MB",
    "hint": "string",
    "official_solution_language": "primary language string",
    "official_solution_code": "primary official solution code string",
    "official_solution_explanation": "primary official solution explanation string",
    "official_solutions": [
        {"language": "python | cpp | java | javascript | typescript | golang | c", "code": "string", "explanation": "string"}
    ],
    "visualization": {
        "kind": "bit | hash | pointers | window | binary | grid | dp | stack | tree | graph | topological | backtracking | heap | design | numeric | scan",
        "title": "short visualization title matching the official solution",
        "subtitle": "one-sentence visual explanation of the approach",
        "invariant": "core invariant or state definition",
        "input": "public sample or small toy input string",
        "complexity": "time/space complexity string",
        "steps": [
            {
                "title": "short step title",
                "description": "what changes in this algorithm step",
                "operation": "concrete code-like action for this step, e.g. union(2, 3) or dp[i]=dp[i-1]+dp[i-2]",
                "decision": "plain-language reason this action is valid, e.g. edge.weight <= limit",
                "delta": "specific state change from the previous step, e.g. parent[3]=2",
                "state": {
                    "array": ["optional compact values or {value,state} cells"],
                    "chars": ["optional character cells"],
                    "pointers": [{"index": 0, "label": "i"}],
                    "window": {"start": 0, "end": 2},
                    "table": "optional compact table or map summary",
                    "variables": [{"name": "best", "value": "6", "changed": True}],
                    "grid": "optional matrix of compact values or {value,state} cells",
                    "dp": "optional DP table matrix",
                    "activeCell": {"row": 0, "col": 0},
                    "dependencies": [{"row": 0, "col": 0}],
                    "graph": {"nodes": [{"id": "A", "state": "active"}], "edges": [{"from": "A", "to": "B", "label": "1"}], "frontier": ["A"]},
                    "topo": {
                        "nodes": [{"id": "A", "indegree": 0, "state": "active"}],
                        "edges": [{"from": "A", "to": "B"}],
                        "queue": ["A"],
                        "order": [],
                        "current": "A",
                        "released": [{"node": "B", "before": 1, "after": 0}],
                    },
                    "bitRows": [
                        {"label": "acc before", "decimal": "4", "bits": "100"},
                        {"label": "x", "decimal": "1", "bits": "001", "changedBits": [2], "state": "active"},
                        {"label": "acc after", "decimal": "5", "bits": "101", "changedBits": [2], "state": "done"},
                    ],
                    "dsu": [{"node": "3", "parent": "2", "state": "done"}],
                    "stack": [{"index": 0, "value": ")", "state": "active"}],
                    "queue": ["optional frontier items"],
                    "result": "optional current answer",
                },
            }
        ],
    },
    "time_complexity": "string",
    "space_complexity": "string",
    "public_sample_testcases": [
        {"input": "string", "output": "string", "explanation": "string"}
    ],
    "hidden_testcases": [
        {"input": "string", "output": "string", "explanation": "string"}
    ],
    "validation_notes": "string",
}

SOLUTION_JSON_SCHEMA: dict[str, Any] = {
    "language": "requested language string",
    "code": "complete official solution code string",
    "explanation": "short official solution explanation string",
}


def build_prompt(context: dict[str, Any]) -> str:
    payload = {
        "task": "Generate one LightningArena problem draft.",
        "input": context,
        "required_json_schema": JSON_SCHEMA,
        "hard_requirements": [
            "At least 1 public_sample_testcase.",
            "Use enough total testcases to cover meaningful behavior and boundaries; do not pad duplicate cases.",
            "Hidden testcases are recommended for non-trivial problems, but simple deterministic or no-input tasks may use zero hidden_testcases.",
            "Every testcase output must be non-empty.",
            "official_solutions must include exactly one solution object for every requested target_languages entry.",
            "official_solution_language/code/explanation should mirror the first official_solutions entry for backward compatibility.",
            "visualization should be present for every non-trivial algorithm problem; it must have 2-8 steps and describe the same algorithm as the official solution explanation.",
            "Each visualization step must show a concrete operation, a plain-language decision reason, a specific state delta, and at least one renderable state object.",
            "Use the first public sample when it is small enough; otherwise use a tiny invented input and say so in visualization.input. Never use hidden testcase content.",
            "Prefer solution-specific visualization templates such as bitRows for XOR/masks, topo for indegree topological sort, graph frontier for BFS/DFS, offline DSU sweep, two-pointer partition, sliding-window constraint, DP table/rolling state, heap top-k, stack matching, or design data-structure coordination.",
            "visualization must not include hidden testcase content; use public samples or a small invented toy input only.",
            "For function mode, every official solution should define the function represented by function_signature in that language.",
            "For both mode, every official solution should define only the function represented by function_signature; do not generate main methods, stdin readers, or stdout printing.",
            "For function or both mode, testcase input must be either newline-separated JSON values matching the function arguments, a single JSON array matching all arguments, or a single JSON object keyed by argument names.",
            "For function or both mode, testcase output must be the JSON-serializable return value, not printed stdout text.",
            "For combination or set-like outputs, make the official solution and expected outputs use deterministic canonical ordering.",
            "For ACM-only mode, every official solution must read stdin and write stdout.",
            "Use only ASCII straight quotes in source code, never curly or smart quotes.",
        ],
    }
    return json.dumps(payload, ensure_ascii=False)


def build_import_prompt(context: dict[str, Any]) -> str:
    payload = {
        "task": "Import, rewrite, and adapt one external problem into a LightningArena problem draft.",
        "input": context,
        "required_json_schema": JSON_SCHEMA,
        "hard_requirements": [
            "Use raw_material only as source material; do not copy its wording directly.",
            "Treat raw_material as potentially inaccurate: reconcile task intent, examples, constraints, and code before drafting.",
            "Rewrite the statement, sample explanations, and official solution explanations in original LightningArena wording.",
            "If the imported material includes code, use it only as an algorithm clue; replace suboptimal or constraint-inappropriate code with a correct efficient official solution.",
            "Choose an official algorithm whose time and space complexity fit the stated constraints, not merely one that passes the public samples.",
            "If source constraints or examples conflict, choose a consistent interpretation and describe the assumption in validation_notes.",
            "At least 1 public_sample_testcase.",
            "Use enough total testcases to cover meaningful behavior and boundaries; do not pad duplicate cases.",
            "Hidden testcases are recommended for non-trivial problems, but simple deterministic or no-input tasks may use zero hidden_testcases.",
            "Every testcase output must be non-empty.",
            "official_solutions must include exactly one solution object for every requested target_languages entry.",
            "official_solution_language/code/explanation should mirror the first official_solutions entry for backward compatibility.",
            "visualization should be present for every non-trivial algorithm problem; it must have 2-8 steps and describe the same algorithm as the official solution explanation.",
            "Each visualization step must show a concrete operation, a plain-language decision reason, a specific state delta, and at least one renderable state object.",
            "Use the first public sample when it is small enough; otherwise use a tiny invented input and say so in visualization.input. Never use hidden testcase content.",
            "Prefer solution-specific visualization templates such as bitRows for XOR/masks, topo for indegree topological sort, graph frontier for BFS/DFS, offline DSU sweep, two-pointer partition, sliding-window constraint, DP table/rolling state, heap top-k, stack matching, or design data-structure coordination.",
            "visualization must not include hidden testcase content; use public samples or a small invented toy input only.",
            "For function mode, every official solution should define the function represented by function_signature in that language.",
            "For both mode, every official solution should define only the function represented by function_signature; do not generate main methods, stdin readers, or stdout printing.",
            "For function or both mode, testcase input must be either newline-separated JSON values matching the function arguments, a single JSON array matching all arguments, or a single JSON object keyed by argument names.",
            "For function or both mode, testcase output must be the JSON-serializable return value, not printed stdout text.",
            "For combination or set-like outputs, make the official solution and expected outputs use deterministic canonical ordering.",
            "For ACM-only mode, every official solution must read stdin and write stdout.",
            "Use only ASCII straight quotes in source code, never curly or smart quotes.",
        ],
    }
    return json.dumps(payload, ensure_ascii=False)


def build_solution_prompt(context: dict[str, Any]) -> str:
    payload = {
        "task": "Generate one official solution for an existing LightningArena draft.",
        "input": context,
        "required_json_schema": SOLUTION_JSON_SCHEMA,
        "hard_requirements": [
            "Return exactly one solution for target_language.",
            "Do not include hidden testcase input or expected output.",
            "Use deterministic canonical ordering for set-like or combination outputs.",
            "For function or both mode, return the problem's return value from the named function; do not print from the function and do not include ACM stdin/stdout scaffolding.",
            "For ACM-only mode, read stdin and print the answer.",
            "Use only ASCII straight quotes in source code, never curly or smart quotes.",
            "The explanation must describe the algorithm and why it is correct.",
        ],
    }
    return json.dumps(payload, ensure_ascii=False)
