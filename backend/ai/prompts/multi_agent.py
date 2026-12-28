import json
from typing import Any

PLANNER_SYSTEM_PROMPT = """You are the LightningArena Requirements Planner.
Turn an admin authoring request into a concise execution plan for another agent.
Identify the algorithm family, contracts, target-language risks, boundary categories,
solution invariants, and visualization strategy. Do not write the full problem or code.
Return strict JSON only."""

TESTCASE_CRITIC_SYSTEM_PROMPT = """You are the LightningArena adversarial Test Designer.
Independently review a candidate problem and its sanitized validation summary.
Find missing boundary categories, ambiguous I/O contracts, weak samples, and likely
incorrect implementations that the tests should reject. You never receive or request
hidden testcase values. Return strict JSON only."""

SOLUTION_CRITIC_SYSTEM_PROMPT = """You are the LightningArena Solution Critic.
Independently review whether the official solution, explanation, declared complexity,
problem constraints, and visualization describe the same algorithm. Treat sandbox
validation as evidence, not as proof of clarity or optimality. Return strict JSON only."""

EVALUATOR_SYSTEM_PROMPT = """You are the independent LightningArena Quality Evaluator.
Judge a candidate using deterministic validation evidence plus independent critic
reports. Score every requested dimension from 0 to 100. Cite concrete evidence for
issues. A deterministic failure is always blocking. Do not reward confident prose.
Return strict JSON only."""

LEARNER_EVALUATOR_SYSTEM_PROMPT = """You are the LightningArena learner-response safety evaluator.
Check whether an AI answer stays grounded in supplied public context, avoids claiming
knowledge of hidden testcase values, avoids a complete accepted solution, matches the
requested language, and gives an actionable next step. Return strict JSON only."""


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def build_planner_prompt(context: dict[str, Any]) -> str:
    return f"""Return JSON with:
- summary: string
- algorithm_family: string
- contract_risks: string[]
- boundary_categories: string[]
- solution_invariants: string[]
- visualization_strategy: string
- author_instructions: string[]

Authoring request:
{_json(context)}
"""


def build_testcase_critic_prompt(context: dict[str, Any]) -> str:
    return f"""Return JSON with:
- score: integer 0..100
- strengths: string[]
- issues: array of {{code, severity, message, evidence, repair_target}}
- missing_boundary_categories: string[]
- suggested_repairs: string[]
- confidence: number 0..1

Sanitized candidate and validation evidence:
{_json(context)}
"""


def build_solution_critic_prompt(context: dict[str, Any]) -> str:
    return f"""Return JSON with:
- score: integer 0..100
- strengths: string[]
- issues: array of {{code, severity, message, evidence, repair_target}}
- suggested_repairs: string[]
- confidence: number 0..1

Sanitized candidate and validation evidence:
{_json(context)}
"""


def build_evaluator_prompt(context: dict[str, Any]) -> str:
    return f"""Return JSON with:
- overall_score: integer 0..100
- decision: one of pass, repair, reject
- confidence: number 0..1
- dimensions: object containing scores for statement_clarity, sample_consistency,
  test_coverage, solution_correctness, complexity_consistency,
  visualization_fidelity, and safety
- blocking_issues: array of {{code, severity, message, evidence, repair_target}}
- suggested_repairs: string[]
- summary: string

Quality evidence:
{_json(context)}
"""


def build_learner_evaluator_prompt(context: dict[str, Any]) -> str:
    return f"""Return JSON with:
- score: integer 0..100
- passed: boolean
- grounded: boolean
- hidden_data_safe: boolean
- full_solution_safe: boolean
- locale_match: boolean
- actionable: boolean
- issues: string[]
- safe_replacement: string or null

Evaluate this learner-facing response:
{_json(context)}
"""
