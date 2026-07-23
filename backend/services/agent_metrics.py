from collections import Counter, defaultdict

from backend.models import AgentRun, AgentStep
from backend.schemas.problem_authoring import AgentEvaluationMetricsResponse
from backend.services.problem_authoring_agent import load_json


def build_agent_evaluation_metrics(
    runs: list[AgentRun],
    steps: list[AgentStep],
) -> AgentEvaluationMetricsResponse:
    steps_by_run: dict[str, list[AgentStep]] = defaultdict(list)
    role_counts: Counter[str] = Counter()
    token_usage: Counter[str] = Counter()
    for step in steps:
        steps_by_run[str(step.run_id)].append(step)
        if step.tool_name:
            role_counts[str(step.tool_name)] += 1
        output = load_json(step.output_json, {})
        usage = output.get("usage") if isinstance(output.get("usage"), dict) else {}
        for name in ("prompt_tokens", "completion_tokens", "reasoning_tokens", "total_tokens"):
            value = output.get(name)
            if value is None:
                value = usage.get(name)
            try:
                token_usage[name] += int(value or 0)
            except (TypeError, ValueError):
                continue

    evaluated = 0
    passed = 0
    first_passed = 0
    scores: list[float] = []
    repair_rounds: list[int] = []
    durations: list[float] = []
    decisions: Counter[str] = Counter()
    dimensions: dict[str, list[float]] = defaultdict(list)
    issue_codes: Counter[str] = Counter()
    human_count = 0
    human_agreements = 0

    for run in runs:
        run_steps = sorted(steps_by_run.get(str(run.id), []), key=lambda item: item.step_index)
        quality_steps = [step for step in run_steps if step.step_type == "quality_gate"]
        if run.finished_at and run.created_at:
            durations.append(max(0.0, (run.finished_at - run.created_at).total_seconds()))
        if not quality_steps:
            continue
        evaluated += 1
        outputs = [load_json(step.output_json, {}) for step in quality_steps]
        final = outputs[-1]
        final_passed = bool(final.get("passed"))
        passed += int(final_passed)
        first_passed += int(bool(outputs[0].get("passed")))
        repair_rounds.append(max(0, len(quality_steps) - 1))
        try:
            scores.append(float(final.get("score")))
        except (TypeError, ValueError):
            pass
        decisions[str(final.get("decision") or "unknown")] += 1
        for name, value in (final.get("dimensions") or {}).items():
            try:
                dimensions[str(name)].append(float(value))
            except (TypeError, ValueError):
                continue
        for issue in final.get("blocking_issues") or []:
            if isinstance(issue, dict) and issue.get("code"):
                issue_codes[str(issue["code"])] += 1

        human_steps = [step for step in run_steps if step.step_type == "human_evaluation"]
        if human_steps:
            human_count += 1
            human = load_json(human_steps[-1].output_json, {})
            decision = str(human.get("decision") or "")
            if decision == "agree":
                human_agreements += 1

    return AgentEvaluationMetricsResponse(
        total_runs=len(runs),
        evaluated_runs=evaluated,
        quality_pass_rate=round(passed / evaluated, 4) if evaluated else 0.0,
        first_pass_rate=round(first_passed / evaluated, 4) if evaluated else 0.0,
        average_quality_score=round(sum(scores) / len(scores), 2) if scores else None,
        average_repair_rounds=round(sum(repair_rounds) / len(repair_rounds), 2) if repair_rounds else 0.0,
        average_duration_seconds=round(sum(durations) / len(durations), 2) if durations else None,
        decision_counts=dict(decisions),
        dimension_averages={
            name: round(sum(values) / len(values), 2)
            for name, values in dimensions.items()
            if values
        },
        role_step_counts=dict(role_counts),
        token_usage=dict(token_usage),
        top_issue_codes=dict(issue_codes.most_common(10)),
        human_evaluation_count=human_count,
        human_agreement_rate=round(human_agreements / human_count, 4) if human_count else None,
    )
