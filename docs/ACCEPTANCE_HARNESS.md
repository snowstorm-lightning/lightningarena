# LightningArena Acceptance Harness

Updated 2026-12-31

Use this checklist to protect the existing OJ and problem authoring workflows during the refactor.
The [V0.1 roadmap](roadmap/v0.1.md) defines SDK and Coding Agent acceptance criteria.
See [verified results and coverage limits](CODEX_PROGRESS.md) before treating a manual item as covered.

With a local judge image, run `ARENA_TEST_DOCKER=1 uv run pytest` to include SDK, Docker,
model doubles, replay and concurrency checks. Keep test databases isolated. The
[manual Docker workflow](../.github/workflows/docker-check.yml) builds the standard images
and runs Docker tests without publishing images or deploying services.
The current `arena benchmark` covers authoring quality gates.

This document is the repeatable acceptance harness for the current product shape. It intentionally avoids printing or storing hidden testcase input, expected output, actual output, JWTs, `.env` values, or AI provider raw responses.

## Automated Baseline

Run these before handing off substantial changes:

```bash
uv lock --check
uv run arena --version
uv run arena benchmark
docker compose --env-file .env.example -f docker-compose.yml config --quiet
docker compose --env-file .env.prod.example -f docker-compose.prod.yml config --quiet
uv run ruff check .
uv run pytest
(cd frontend && npm run build)
(cd frontend && npm test)
```

Before using existing volumes, follow [MIGRATION.md](MIGRATION.md). For judge,
worker or sandbox changes that require rebuilding local images, run the following
in a verified development environment.

```bash
docker compose up --build -d api worker agent-worker
docker compose ps
```

Then check:

```text
GET http://127.0.0.1:8010/api/v1/health
```

Expect HTTP 200 with `{"status":"healthy","app":"LightningArena"}`.

## Browser Smoke Matrix

Use the in-app browser or an equivalent local browser against `http://127.0.0.1:8010`.

### Anonymous And Auth

- Open the app and verify the problem library renders.
- Toggle the problem library between card layout and OJ-style list layout; reload and verify the chosen layout persists.
- Register a disposable local account with a non-production email address.
- Verify validation errors render as readable text and never as `[object Object]`.
- Log in with the disposable account.
- Log out and log back in.
- Switch Chinese/English locale and verify navigation/auth/settings copy stays natural in the active locale.

### Problem Library

- Search `Two Sum`; expected: the Two Sum problem remains visible.
- Switch to Chinese and search `两数之和`; expected: the localized Two Sum card remains visible.
- Filter by difficulty and by a public tag.
- Move pagination forward/backward where enough data exists.
- Click a training graph node and verify the library reopens with the corresponding tag filter.

### Interactive System Guide

- Open `docs/project-guide/interactive/index.html` directly, or serve the repository root with
  `uv run python -m http.server 8765 --bind 127.0.0.1` and open
  `/docs/project-guide/interactive/`.
- Verify there is no System Guide entry in the LightningArena product navigation and `/guide/judge-pipeline`
  is not a dedicated API SPA entrypoint.
- Switch between System map, Judge walkthrough, Data relationships, and Agent quality.
- In Judge walkthrough, select Normal Submit, Run comparison, Worker offline, and Judge timeout; verify the explanation changes and the expected step receives focus.
- Use Previous/Next and direct step buttons. Verify the detail panel updates input, state change, design reason, and local source entry without a page reload.
- Verify the repository-relative path and `rg` command can be copied, the local-file link resolves
  inside the checkout, and GitHub is presented only as a secondary fallback.
- Switch light/dark mode. At desktop and narrow mobile widths, verify cards remain readable without horizontal page overflow.
- Navigate the topic, scenario, step, Previous/Next, and source controls by keyboard.
- Verify the complete text transcript remains visible so the teaching content does not depend on interaction.

### Workbench

- Open a function-mode problem.
- Switch programming language.
- Toggle function mode and ACM mode where supported.
- Verify the central editor remains usable at 1280 px wide, with no clipped AI/detail panel.
- Toggle code completion from the workbench toolbar, reload, and verify the preference persists.
- Run public cases from the starter; a failure is acceptable if the starter is intentionally incomplete.
- Add a custom run case and verify the case tab close button appears on hover/focus and deletes the case.
- Replace starter code with a known local test solution and run public cases again.
- Submit once and verify status moves through pending/judging/result using WebSocket-first status with polling fallback available.
- Verify the judge details show public cases only. Hidden testcase rows may show aggregate counts or hidden labels only, never hidden input, expected output, or actual output.

### AI Copilot

- Request a hint in the active locale.
- Request an explanation after a failed public run.
- Run or submit again with corrected code.
- Expected: stale hint/explain/review/chat state is cleared for the new submission, and late AI responses from the old submission do not reappear.
- Request review and chat only after a current submission exists.
- Verify each returned AI surface shows an answer-evaluation score. A deliberately
  unsafe evaluator fixture must replace the answer rather than render the rejected content.

### Settings

- Save profile fields with valid disposable data.
- Trigger a validation error with invalid disposable data.
- Expected: readable error text, no `[object Object]`, no tokens, and no provider payloads.

### Admin

- Log in as a locally bootstrapped disposable admin.
- Open the admin console.
- Verify user list search, role filter, status filter, and pagination.
- Toggle a disposable user's active state and restore it.
- Change a disposable user's role only if the test environment can safely restore it.
- Verify problem list search, difficulty filter, visibility filter, and pagination.
- Change a problem difficulty and restore it.
- Toggle problem visibility and restore it.
- Verify hidden testcase content is not shown; counts are acceptable.
- Generate or select a validation-failed problem draft and verify the validation area shows failed checks, aggregate counts, failed-case counts, and sandbox statuses only. It must not show hidden testcase bodies, expected outputs, actual outputs, raw stderr, or provider payloads.
- Open the `导入题目` tab, paste a disposable public-domain or self-written problem-style paragraph longer than 20 characters, add optional source URL/import notes, and verify `导入为草稿` calls the admin import flow.
- Verify the run timeline contains planning, author, deterministic validation,
  testcase review, solution review, evaluation, and quality-gate evidence.
- Verify a failed quality gate starts a bounded repair round and reruns all gates.
- Manually edit and revalidate a draft; verify a new
  `deterministic_manual_quality_gate` step replaces the stale quality result.
- Verify the quality overview shows evaluated runs, score, pass rates, and repair rounds.
- Submit an “认可评估” human calibration and verify a `human_evaluation` step appears.
- Restart `agent-worker` during a disposable run and verify the Redis pending message
  is reclaimed without creating a second draft.
- Select the imported draft and verify it shows a `导入` chip, source summary, raw material length, and a collapsible admin-only raw preview.
- Verify published/public problem views do not show imported raw material or source metadata.
- Verify the current admin surface exposes user/problem/testcase/solution management and draft review basics; submission audit, judge queue, and system health remain planned follow-ups.

## Visual Screenshot Inventory

Capture or visually inspect these screens after frontend layout changes:

- Learner dashboard/current library landing state.
- Problem library with empty, loading, filtered, and populated states.
- Workbench at 1280 px and mobile/tablet breakpoints.
- AI Copilot panel after idle, failed run, and accepted submit states.
- AI Copilot response accepted by the evaluator and a response replaced by the
  deterministic safety fallback.
- Judge timeline and submission trail.
- Training graph.
- Repository-local interactive system guide: Judge walkthrough and Agent quality topics.
- Auth page.
- Settings page.
- Admin dashboard/users/problems panels.
- Admin original authoring and imported draft panels.
- Error states for auth/settings/admin validation.

## Safety Checks

- Search visible browser text after a full submit for hidden testcase sentinels used in local tests. The expected result is no hidden input, expected output, or actual output.
- Do not save screenshots or logs that contain JWTs, `.env` values, provider responses, or hidden testcase content.
- Do not send hidden testcase content to AI provider requests. AI context may include public samples, user code, aggregate verdict, and safe hidden-failure summaries only.
- Imported raw material may be sent only through the admin import flow and must remain admin-only metadata afterward. It must not appear in public problem responses, learner AI prompts, screenshots, or logs.
- Admin UI access is not a security boundary. Confirm backend routes still use server-side admin checks.

## Automation Roadmap

No Playwright dependency is added in this batch. The current minimum harness is the automated baseline plus the browser smoke matrix above. A future Playwright suite should live under `frontend/e2e/` and cover:

- Auth happy path and validation errors.
- Problem search/filter/navigation in both locales.
- Function and ACM run/submit flows.
- WebSocket-first status plus polling fallback.
- AI locale behavior and stale-state prevention.
- Settings save/error behavior.
- Admin user/problem management with server-side permission tests.
- Screenshot smoke baselines for library, workbench, AI panel, graph, settings, and admin.
