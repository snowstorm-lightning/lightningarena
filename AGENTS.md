# LightningArena Development Guidelines

Last updated 2027-01-01

## Product and naming

LightningArena is the Lightning platform for training and evaluating autonomous coding agents.
The SDK and CLI support Python algorithm tasks and small offline repository repairs,
with isolated interaction, candidate evaluation and reproducible experiments. The Web
platform also supports AI assistance, problem authoring and quality evaluation.
Training with LightningMind and research automation with LightningLab remain future work.

- Use `LightningArena` for the product, `lightningarena` for the Python package and default database, `arena` for the CLI and `lightningarena-web` for the frontend package.
- Prefix application settings with `ARENA_` and images with `lightningarena-`. Only `ARENA_PUBLIC_` settings may reach the frontend. The target domain is `arena.snowstormlightning.top`.
- Keep existing `backend` module paths working. The CLI wraps existing management commands.
- Before starting an upgraded checkout, follow [the migration guide](docs/MIGRATION.md) to identify and back up the actual PostgreSQL and Redis volumes. Keep production rollout and DNS changes separate from repository changes.

## V0.1 design and implementation scope

The [architecture](docs/architecture/overview.md), [decision records](docs/decisions/README.md)
and [roadmap](docs/roadmap/v0.1.md) describe the accepted design. Check
[progress](docs/CODEX_PROGRESS.md) before assuming any new entry point exists.

- Keep one Python project. SDK logic must be usable without platform services or imports from FastAPI, SQLAlchemy, Redis and `backend`. Keep the existing management commands available through lazy imports.
- Reuse one asynchronous execution path for synchronous callers, asynchronous callers and bounded local experiments. Preserve the lower-level environment interface for external policies.
- Enforce Docker isolation for all untrusted execution. Freeze submissions before independent evaluation in a fresh environment. Keep private grading material out of solving workspaces, model inputs, public events and exports.
- Use `function` and `stdio` in new SDK task definitions. Preserve the existing OJ API and persisted `acm` and `both` values at the adapter boundary.
- Distinguish problem authoring from task solving. Report scripted actions, mock model calls, real Docker execution and real model experiments separately.

## V0.2 data and cross-project contracts

The [integration plan](docs/architecture/lightning-integration.md), [data contracts](docs/architecture/programming-data.md)
and [session design](docs/architecture/session-and-inference.md) describe the integration boundaries.
Use the [V0.2 acceptance plan](docs/roadmap/v0.2.md) to distinguish shipped Arena functionality
from pending Mind training and Lab integration. Keep Arena independent of Mind and Lab internals.
Arena reports evaluation facts. Mind computes training rewards and losses under Lab's experiment policy.
Keep training and external model permissions separate from ordinary exports.
Never send private imports, internal releases, full runs or cache directories to a trainer.
Use the filtered SFT export and keep the independent reader, schemas and fixtures in
`contracts/` aligned. Preserve holdout groups across sources, interfaces and derived records.
Treat downloaded source and tests as data. Run candidate and reference code only in Docker.

## Current Stack

- Backend: Python 3.11+ as declared in `pyproject.toml`, FastAPI, SQLAlchemy 2.0, Pydantic v2, Redis Streams, PostgreSQL 14+.
- Judge: Docker-based sandbox execution via the Python Docker SDK. No environment may run candidate code on the host, even with legacy settings.
- Frontend: React + TypeScript + Vite, TanStack Query, Zustand, Monaco editor, React Flow.
- Tooling: `uv`, `ruff`, `pytest`, `npm`, Docker Compose.
- AI providers: DeepSeek-compatible API profile and a local Qwen profile. API keys stay in `.env`; never commit real secrets.

## Project Layout

```text
lightningarena/  # SDK, CLI, data/ and Session. See docs/roadmap/v0.2.md for the source map.
contracts/       # Mind schemas, examples, standalone SFT reader and Docker rehearsal
backend/
├── ai/           # AI provider configuration, prompts, response schemas
├── api/          # FastAPI route modules
├── core/         # Settings, database, security, logging
├── models/       # SQLAlchemy models
├── schemas/      # Pydantic API schemas
├── scripts/      # Seed/admin utilities
├── services/     # Platform business logic and compatibility imports for SDK wrappers
└── worker/       # Judge worker
frontend/
├── src/
│   ├── components/
│   ├── lib/
│   ├── stores/
│   └── main.tsx
tests/            # Backend tests
docs/             # Current guides, architecture decisions, roadmap and handoff
```

## Required Commands

Run these before handing off substantial changes:

```bash
uv run ruff check .
uv run pytest
(cd frontend && npm run build)
(cd frontend && npm test)
```

For Docker integration use `ARENA_TEST_DOCKER=1 uv run pytest` with the local judge
image. Run `uv run arena tasks list` and verify the minimal wheel outside the checkout
after packaging changes. Keep `.arena/` ignored. Preserve private seeds separately from
public runs. Use only trusted Python agents, model endpoints and task manifests.
For data or exchange changes include the optional Parquet tests with
`ARENA_TEST_DOCKER=1 uv run --extra data pytest` and rehearse using
`uv run python contracts/preflight.py`. The rehearsal uses simulated model responses.

When Docker behavior changes and a rebuild is genuinely required, also run:

```bash
docker compose up --build -d api
```

Do not use `--build` for routine startup, UI review, or "start the service" requests.
Reuse the existing environment first.

For ad hoc Python commands, one-off scripts, and local verification snippets, default to:

```bash
uv run python
```

Do not probe or rely on bare `python` first unless the task is specifically about interpreter discovery or PATH debugging.

## Local Runtime Rules

- PostgreSQL, Redis, API, Worker, and related local runtime services are Docker-managed in this project. For any "start the service" or local runtime request, start/reuse them through Docker Compose; do not start the backend API or worker on the host unless the user explicitly asks for host-direct mode.
- Do not start or depend on host PostgreSQL/Redis for local LightningArena runtime unless the user explicitly asks for that mode. The normal local database and Redis are the Compose services `postgres` and `redis`.
- Run database migrations against the Docker-managed database from inside the API container, for example `docker compose exec api uv run alembic -c backend/alembic.ini upgrade head`. Do not run host-side Alembic against `localhost:5433` for routine local runtime work.
- Before starting services, inspect current state with `docker compose ps` and listening ports. Reuse running containers and existing images.
- For routine startup or UI inspection, use non-building commands such as `docker compose up -d postgres redis api worker` and `cd frontend && npm run dev`; do not run `docker compose up --build`, `docker compose build`, `npm install`, or other dependency/image download commands unless required by a missing environment or explicitly approved by the user.
- If an image/container/dependency is missing and a build or download would be needed, stop and explain the situation before starting the expensive command.
- Vite is already configured to proxy `/api` and `/ws` to the Compose API on `127.0.0.1:8010`; prefer that path for browser review.

## Product Constraints

- Do not leak hidden test cases in UI, logs, docs, or AI prompts.
- AI prompts may include public samples and aggregate verdict details only; never include hidden case content.
- Keep public-sample behavior aligned with the current LightningArena product. Remove incompatible legacy public-input assumptions instead of preserving old behavior.
- Function mode and ACM mode are both first-class. Function mode should provide a clear starter frame; ACM mode should provide stdin/stdout starter code.
- The UI supports Chinese and English. Avoid mixed-language screens; AI output should follow the active page locale.
- Admin-only features must be gated by server-side role checks as well as frontend navigation.

## Dependency Rules

- Do not add dependencies without confirming they are needed and updating lock/config files.
- Numpy and PyTorch are allowed judge/runtime dependencies for AI algorithm exercises.
- Local Qwen support is configured as an HTTP provider profile; installing or running `llama-server`/model files may require user action.

## Code Style

- Prefer existing service and schema patterns over new abstractions.
- Keep edits scoped to the requested workflow.
- Use `rg` for search.
- Use `apply_patch` for manual file edits.
- Do not revert unrelated user changes in a dirty worktree.

## Documentation

- Keep `README.md`, `README.zh-CN.md`, `docs/CODEX_PROGRESS.md`, and `docs/CODEX_HANDOFF.md` current after behavior changes.
- Final handoffs should summarize test results and any known blockers.
