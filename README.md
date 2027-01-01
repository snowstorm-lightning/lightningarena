# LightningArena

English | [简体中文](README.zh-CN.md)

The target domain is `arena.snowstormlightning.top`. The rollout and DNS switch are pending.

![Python 3.11+](https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-API-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=0B1220)
![Docker](https://img.shields.io/badge/Docker-sandbox-2496ED?logo=docker&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14+-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-Streams-DC382D?logo=redis&logoColor=white)

LightningArena is the Lightning platform for training and evaluating autonomous
coding agents.

**Available today** — Practice 108 algorithm problems in a bilingual workbench,
run public samples, and submit code to an isolated Docker judge. AI tools provide
hints and feedback. Administrators can author problems with multiple agents and
evaluate draft quality against deterministic checks.

**V0.2 SDK and CLI.** Import and version programming datasets, generate Python
solutions, repair small repositories and export approved SFT records. The built-in
agent and an external sampler share one execution loop. Arena freezes each submission
and evaluates it in a fresh Docker environment. Real LightningMind training and
LightningLab orchestration are pending.

The [documentation index](docs/README.md) separates the running product from the
[target architecture](docs/architecture/overview.md), [design decisions](docs/decisions/README.md)
and [acceptance roadmap](docs/roadmap/v0.2.md). The design documents are in Chinese.
The existing `arena benchmark` checks problem authoring quality.

## Rehearse the Mind integration

Start with the [versioned contracts and offline fixtures](contracts/README.md) to
check a consumer without Docker or the Arena SDK.

From the checkout with the local judge image installed, run the following commands.
The rehearsal uses synthetic tasks, mock replies, real Docker execution and an
independent Python reader. Each run creates a private directory under
`.arena/preflight/`. Only the approved `sft/` export is intended for the trainer.

```bash
uv run arena data --help
uv run python contracts/preflight.py
```

See the [V0.2 acceptance plan](docs/roadmap/v0.2.md), [data CLI](docs/guide-data.md),
[Mind guide](docs/guide-mind.md), [external sampler](docs/guide-session.md) and
[paired evaluation](docs/guide-comparison.md). Parquet support is optional through
`uv run --extra data arena data …`. Sources include local files, packaged OJ seeds,
Hugging Face, ModelScope and GitHub. Releases are separate from the cache and work offline.

## Run a coding task

Use Python 3.11+, uv and Docker. Check `docker image inspect lightningarena-judge:latest`.
If missing, build the image from the checkout with
`docker build -f Dockerfile.judge -t lightningarena-judge:latest .`. The first build downloads
compilers and runtime libraries. The SDK runs without the web stack, PostgreSQL or Redis.
Use `uv build --wheel` to package it for a clean environment.

```bash
uv run arena tasks list
uv run arena run two-sum --interface function --agent mock
uv run arena run two-sum --interface stdio --agent scripted
uv run arena run stats --agent mock
uv run arena experiment run --agents single mock --max-concurrency 2
```

```python
import lightningarena as arena

task = arena.load_task("stats")
result = arena.run(task, arena.example_agent(task, "mock"))
print(result.episode_id, result.evaluation_verdict, result.reward)
```

Use `await arena.run_async(task, agent)` in an existing event loop. The examples use
scripts and mock completions. For a real text endpoint supply `--agent coding --base-url … --model …`
and, if needed, set `ARENA_MODEL_API_KEY` in the process environment. Only send tasks
to endpoints authorized to receive their contents.

Set `RUN_DIR` to the directory printed by the run. Use `uv run arena replay "$RUN_DIR"`
for offline events, append `--reexecute` to repeat actions in Docker, or use
`uv run arena evaluate "$RUN_DIR"` to grade only the frozen candidate. Keep
`.arena/private/` local and separate from shared records. See the
[Chinese source guide](docs/architecture/learning.md).

**Upgrading an existing installation?** Read the [migration guide](docs/MIGRATION.md)
before starting Compose. Changing the project name changes the default volume
names. Keep the original environment file and back up both data stores.

New to the codebase? Start with the
[LightningArena newcomer guide](docs/project-guide/README.md), then complete the
[first-day walkthrough](docs/project-guide/00-first-day.md). The guide now starts
with a runnable Run/Submit loop, builds a system map, traces one real request,
walks through a first low-risk contribution, and only then branches into
frontend, judging, AI safety, multi-agent evaluation, and operations topics.
The repository-local
[interactive system guide](docs/project-guide/interactive/index.html) provides
clickable system, judge, data-lifecycle, and Agent-quality walkthroughs without
adding developer documentation to the production product or API routes.

## Current Features

- **Sandbox judging.** Submissions are persisted by
  FastAPI, queued through Redis Streams, consumed by a supervised worker, and run
  inside locked-down Docker sandbox containers.
- **Two problem modes.** The same platform supports starter-frame function tasks
  and classic ACM stdin/stdout tasks. Dual-mode content can share logical
  testcase metadata while exposing the right learner workflow for each mode.
- **AI that knows the boundary.** Hints, explanations, reviews, chat, and admin
  Agents use public samples, verdicts, user code, and safe summaries. Hidden
  testcase input, expected output, and actual output stay out of learner prompts.
- **Visual learning.** Official solutions can link into
  interactive algorithm visualizations with operations, decisions, state deltas,
  invariants, and renderable panes such as topological queues, bit tables,
  windows, stacks, grids, heaps, DSU rows, and graph frontiers.
- **Admin operations built into the product.** Admins can generate original
  drafts, import external material, stream Agent traces over SSE, validate
  official solutions in the sandbox, edit testcase sets, manage permissions, and
  publish multilingual solutions after review.
- **Deployable engineering shape.** Docker Compose is the local runtime path,
  GitHub Actions builds API/worker images, the judge runtime is containerized,
  and AI providers are configured through OpenAI-compatible profiles.

## Tech Stack at a Glance

| Layer | Technologies |
| --- | --- |
| Backend API | Python 3.11+, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic |
| Data and queue | PostgreSQL 14+, Redis Streams, Redis Pub/Sub |
| Judge runtime | Python Docker SDK, Docker sandbox containers, worker watchdogs, dead-letter handling |
| Frontend | React, TypeScript, Vite, Tailwind CSS, Monaco Editor, TanStack Query, Zustand, Zod |
| Rich UI | React Flow, Shiki, xterm, DOMPurify, marked, Pretext text measurement |
| AI layer | OpenAI-compatible HTTP providers, DeepSeek profiles, local Qwen/llama.cpp profile |
| Tooling and CI/CD | `uv`, `ruff`, `pytest`, `npm`, Vitest, Docker Compose, GitHub Actions, container registry |

## Product Tour

1. **Problem library:** search, filter, switch card/list density, inspect mode
   badges, and jump into recommended practice.
2. **Coding workbench:** read the statement, edit Monaco code, run public cases,
   submit hidden judging, compare output diffs, and keep AI follow-up next to the
   verdict.
3. **Solution-to-visualization flow:** after reading an official solution,
   learners can open a dedicated visualizer and step through the exact algorithm
   idea behind the problem.
4. **Learning graph:** React Flow turns tags into a learning path with
   prerequisites, advanced topics, combinations, progress, recommended problems,
   and visual-demo shortcuts.
5. **Admin console:** author, import, validate, repair, review, and publish
   problems from one protected workspace with server-side role checks.
6. **Bilingual theme system:** Chinese/English and light/dark preferences are
   shared across the library, workbench, graph, auth flow, and admin console.

## Page Showcase

These screenshots show the local production frontend build with public seed
problems and simulated API responses for accounts, statistics and model availability.

| Problem Library | Coding Workbench |
| --- | --- |
| ![LightningArena problem library with filters, recommendation, progress metrics, and problem cards](docs/screenshots/library-en.png) | ![LightningArena coding workbench with statement, Monaco editor, run inputs, result panel, and AI judge copilot](docs/screenshots/workbench-en.png) |
| Searchable catalog with filters, totals, completion stats, recommendation entry, card/list layouts, mode badges, and per-problem acceptance metrics. | Three-panel practice surface with statement, editor, public-run input, result area, realtime judging hooks, and a context-aware AI copilot. |

| Algorithm Visualizer | Learning Graph |
| --- | --- |
| ![LightningArena algorithm visualizer for Alien Dictionary with topological sort steps, state panes, and controls](docs/screenshots/visualizer-en.png) | ![LightningArena learning graph with prerequisite edges, topic cards, mastery counts, and node details](docs/screenshots/graph-en.png) |
| Problem-specific and template-based walkthroughs show inputs, invariants, operations, decisions, deltas, visual state, and step controls. | React Flow learning path maps prerequisites, advanced topics, combined techniques, progress counts, and shortcuts into related practice. |

| Admin Agent Console | Auth Flow |
| --- | --- |
| ![LightningArena admin Problem Agent console with model selection, target languages, constraints, sessions, timeline, and draft preview](docs/screenshots/admin-en.png) | ![LightningArena login and registration screen filled with a demo admin account](docs/screenshots/auth-en.png) |
| Admins configure target languages, constraints, authoring/import mode, model profile, draft sessions, sanitized timelines, and preview panels before publishing. | Dedicated login/register surface keeps accounts, submissions, drafts, settings, and AI feedback tied together. |

## Quick Start

These instructions are for a fresh installation. The Python package is
`lightningarena` (CLI `arena`) and the frontend package is `lightningarena-web`.
Application settings use `ARENA_`. New installs use the `lightningarena` database
and `lightningarena-` image prefix.

Linux/WSL prerequisites:

- Docker Engine or Docker Desktop with Linux containers enabled.
- Python 3.11+ and `uv` for host-side backend checks.
- Node.js `20.19+` or `22.12+` and npm `10+` for frontend builds.
- On WSL, keep the checkout on the Linux filesystem, for example under
  `~/projects`, not under `/mnt/c`, so bind mounts and dependency installs stay
  fast and preserve Linux file semantics.

```bash
git clone https://github.com/snowstorm-lightning/lightningarena.git
cd lightningarena
test -f .env || cp .env.example .env
docker compose up -d postgres redis api worker agent-worker
```

On Windows PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose up -d postgres redis api worker agent-worker
```

Open:

```text
http://127.0.0.1:8010
```

Seed the bundled problem set:

```bash
docker compose exec api uv run python -m backend.scripts.seed_data
```

Create the first administrator from a trusted shell:

```bash
docker compose exec api uv run arena create-admin --username admin --email admin@example.com
```

The admin script prompts for a password without echoing it. For automation,
set `ARENA_ADMIN_PASSWORD` in a trusted shell and forward it with
`docker compose exec -T -e ARENA_ADMIN_PASSWORD api uv run arena create-admin`
and the same username and email options.

Run `uv run arena --help` to list commands. The bundled `uv run arena benchmark`
checks the problem-authoring quality gate offline. Database-backed commands
such as `docker compose exec api uv run arena report` use the API container's settings.

## Local Development

Local LightningArena runtime is Docker-first. PostgreSQL, Redis, API, Worker, and judge
runtime should be started and reused through Docker Compose; do not run the API
or Worker directly on the host for normal local development. Run Alembic against
the Docker-managed database from inside the API container.

Backend/runtime:

```bash
test -f .env || cp .env.example .env
docker compose ps
docker compose up -d postgres redis api worker agent-worker
docker compose exec api uv run alembic -c backend/alembic.ini upgrade head
docker compose ps
```

Host-side Python commands are still used for checks and tests:

```bash
uv sync --extra dev
uv run ruff check .
uv run pytest
```

Frontend:

```bash
cd frontend
npm ci
npm run dev
```

The Vite dev server can call the same-origin API by default. Set
`ARENA_PUBLIC_API_BASE_URL` only when the API runs on a separate origin.

Docker Compose and production set `ARENA_JUDGE_ASYNC=true` with
`ARENA_JUDGE_INLINE_FALLBACK=false`, so a missing Redis/worker path returns
`503 Judge service unavailable` instead of moving submission load into the API
process.

The worker also runs each queued judge task in a child process by default. The
parent process keeps the Redis heartbeat, records an active-task marker, and
terminates a stuck child after `ARENA_JUDGE_TASK_HARD_TIMEOUT_SECONDS` before retrying
or dead-lettering the stream message.

## AI Configuration

AI is disabled by default, so the core OJ flow works without any model server or
API key.

```bash
ARENA_AI_PROVIDER=disabled
```

Hosted OpenAI-compatible provider example:

```bash
ARENA_AI_PROVIDER=openai_compatible
ARENA_AI_BASE_URL=https://api.deepseek.com
ARENA_AI_API_KEY=your-provider-key
ARENA_AI_MODEL=deepseek-v4-flash
```

Named profiles used by the in-page model selector:

```bash
ARENA_AI_DEEPSEEK_BASE_URL=https://api.deepseek.com
ARENA_AI_DEEPSEEK_API_KEY=your-provider-key
ARENA_AI_DEEPSEEK_MODEL=deepseek-v4-flash

ARENA_AI_DEEPSEEK_PRO_BASE_URL=https://api.deepseek.com
ARENA_AI_DEEPSEEK_PRO_API_KEY=your-provider-key
ARENA_AI_DEEPSEEK_PRO_MODEL=deepseek-v4-pro
ARENA_AI_DEEPSEEK_PRO_TIMEOUT_SECONDS=180
ARENA_AI_DEEPSEEK_PRO_MAX_OUTPUT_TOKENS=16000
ARENA_AI_AUTHORING_REPAIR_ATTEMPTS=6
ARENA_AI_MULTI_AGENT_ENABLED=true
ARENA_AI_AGENT_EVALUATOR_PROFILE=
ARENA_AI_AGENT_QUALITY_THRESHOLD=82
ARENA_AI_AGENT_QUALITY_REPAIR_ATTEMPTS=2
ARENA_AI_AGENT_MUTATION_TESTING_ENABLED=true
ARENA_AI_AGENT_MUTATION_SCORE_THRESHOLD=0.60
ARENA_AI_LEARNER_RESPONSE_EVALUATION_ENABLED=true
ARENA_AI_AGENT_ASYNC=true
ARENA_AI_AGENT_TASK_MAX_RETRIES=3
ARENA_AI_AGENT_PENDING_IDLE_MS=30000
ARENA_AI_AGENT_WORKER_HEARTBEAT_TTL_SECONDS=15

ARENA_AI_QWEN_BASE_URL=http://host.docker.internal:8080/v1
ARENA_AI_QWEN_API_KEY=sk-no-key-required
ARENA_AI_QWEN_MODEL=qwen2.5-coder-7b-instruct-q4_k_m
```

For normal OpenAI-compatible DeepSeek API calls, use `deepseek-v4-pro` or
`deepseek-v4-flash` directly.

LightningArena exposes `GET /api/v1/ai/profiles` for the frontend model selector. The
API checks the configured profiles in the background with a short timeout and
caches availability for 60 seconds. Regular users only see currently available
profiles; administrators can also see unavailable profiles and a safe failure
reason. Selecting `default` auto-routes to the first healthy profile in this
order: default config, DeepSeek Pro, DeepSeek, then local Qwen. The admin
Problem Agent defaults to DeepSeek Pro when available, while normal user AI
controls continue to prefer `default`. AI calls still validate the provider at
request time, so a model going offline returns a normal 503 instead of breaking
API startup.

Admin authoring is a persisted multi-agent workflow rather than a single
generation call. A requirements planner guides the author, independent testcase
and solution critics review the candidate, deterministic schema/sandbox/mutation
checks provide hard evidence, and a quality evaluator either opens a targeted
repair cycle or marks the draft ready for human review. A model score can never
override a failed deterministic check. Docker deployments send these long jobs
through `agent-worker` on Redis Streams; pending tasks can be reclaimed after a
worker restart.

Learner hints, explanations, reviews, and chat remain latency-conscious single
generation calls, followed by an independent response evaluator. Answers that
claim hidden-test knowledge, expose a complete solution, are ungrounded, or fail
the locale/actionability checks are replaced with safe guidance. The response
quality score is visible in the Copilot.

Agent evaluation commands:

```bash
# Versioned, deterministic gate regression dataset
uv run arena benchmark

# Aggregated scores, repair rounds, role counts, and human agreement from PostgreSQL
docker compose exec api uv run arena report --limit 500
```

### Local Qwen Deployment

LightningArena talks to local Qwen through llama.cpp's OpenAI-compatible
`llama-server`. The tested profile uses the official
[Qwen/Qwen2.5-Coder-7B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF)
model with the `Q4_K_M` quantization and the local model id
`qwen2.5-coder-7b-instruct-q4_k_m`.

LightningArena does not ship model files or `llama-server`. Keep them outside the
repository, for example under `$HOME/Models/qwen` on Linux/WSL or
`%USERPROFILE%\Models\qwen` on Windows, so large binaries and model weights never
enter git.

Expected Linux/WSL local layout:

```text
$HOME/Models/qwen/
  llama-server  # optional when llama.cpp is installed globally
  qwen2.5-coder-7b-instruct-q4_k_m.gguf
  start-qwen-llama-server.sh
```

Expected Windows local layout:

```text
%USERPROFILE%\Models\qwen\
  llama-server.exe  # optional when llama.cpp is installed globally
  qwen2.5-coder-7b-instruct-q4_k_m.gguf
  start-qwen-llama-server.ps1
  stop-qwen-llama-server.ps1
```

Recommended Linux/WSL setup:

```bash
mkdir -p "$HOME/Models/qwen"
python3 -m pip install -U huggingface_hub
huggingface-cli download Qwen/Qwen2.5-Coder-7B-Instruct-GGUF \
  --include "qwen2.5-coder-7b-instruct-q4_k_m.gguf" \
  --local-dir "$HOME/Models/qwen"
```

If `llama-server` is installed globally, create
`$HOME/Models/qwen/start-qwen-llama-server.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

root="$HOME/Models/qwen"
server="$root/llama-server"
if [ ! -x "$server" ]; then
  server="$(command -v llama-server)"
fi

exec "$server" \
  -m "$root/qwen2.5-coder-7b-instruct-q4_k_m.gguf" \
  --alias qwen2.5-coder-7b-instruct-q4_k_m \
  --host 127.0.0.1 \
  --port 8080 \
  -c 8192 \
  -ngl 999
```

Then make it executable:

```bash
chmod +x "$HOME/Models/qwen/start-qwen-llama-server.sh"
```

Recommended Windows install path:

1. Install llama.cpp with WinGet:

   ```powershell
   winget install llama.cpp
   llama-server --version
   ```

   If `llama-server` is not found, close and reopen PowerShell so the updated
   `PATH` is loaded.

2. Create a model directory:

   ```powershell
   New-Item -ItemType Directory -Force "$env:USERPROFILE\Models\qwen"
   ```

3. Install the Hugging Face downloader:

   ```powershell
   py -m pip install -U huggingface_hub
   ```

4. Download the Q4_K_M GGUF file:

   ```powershell
   huggingface-cli download Qwen/Qwen2.5-Coder-7B-Instruct-GGUF `
     --include "qwen2.5-coder-7b-instruct-q4_k_m.gguf" `
     --local-dir "$env:USERPROFILE\Models\qwen"
   ```

5. If you installed llama.cpp with WinGet, the start script below can find it
   through `PATH`. To inspect the resolved path, run:

   ```powershell
   Get-Command llama-server
   ```

Manual binary install path:

1. Open the [llama.cpp releases page](https://github.com/ggml-org/llama.cpp/releases).
2. Download the latest Windows asset that matches the machine:
   - `Windows x64 (CPU)` for CPU-only or unknown GPU setups.
   - `Windows x64 (CUDA 12/13)` plus the matching `CUDA DLLs` asset for NVIDIA
     GPU offload.
   - `Windows x64 (Vulkan)` for Vulkan-capable GPU setups.
3. Extract the zip into `%USERPROFILE%\Models\qwen`.
4. Confirm that `%USERPROFILE%\Models\qwen\llama-server.exe` exists.
5. Download `qwen2.5-coder-7b-instruct-q4_k_m.gguf` from the Qwen Hugging Face
   model page into the same directory. The `huggingface-cli download` command
   above is preferred because it can resume large downloads.

Source build path, useful when no binary matches the machine:

```bash
git clone https://github.com/ggml-org/llama.cpp.git
cd llama.cpp
cmake -B build
cmake --build build -j --target llama-server llama-cli
```

Then copy the built `llama-server` binary into `$HOME/Models/qwen` on Linux/WSL
or `%USERPROFILE%\Models\qwen` on Windows, or point the start script to the
build output.

Example `%USERPROFILE%\Models\qwen\start-qwen-llama-server.ps1`:

```powershell
$root = "$env:USERPROFILE\Models\qwen"
$server = Join-Path $root "llama-server.exe"
if (-not (Test-Path $server)) {
  $server = (Get-Command llama-server -ErrorAction Stop).Source
}

& $server `
  -m "$root\qwen2.5-coder-7b-instruct-q4_k_m.gguf" `
  --alias qwen2.5-coder-7b-instruct-q4_k_m `
  --host 127.0.0.1 `
  --port 8080 `
  -c 8192 `
  -ngl 999
```

If the machine has no supported GPU, remove or lower `-ngl`. Keep the server
listening on `127.0.0.1:8080`; the API path is `http://127.0.0.1:8080/v1`.

If you use another GGUF file, keep `--alias`, `ARENA_AI_MODEL`, and `ARENA_AI_QWEN_MODEL`
aligned.

Quick alternative: if `llama-server` is already installed and you do not need a
fixed local GGUF path, llama.cpp can download from Hugging Face directly:

```bash
llama-server \
  -hf Qwen/Qwen2.5-Coder-7B-Instruct-GGUF:Q4_K_M \
  --alias qwen2.5-coder-7b-instruct-q4_k_m \
  --host 127.0.0.1 \
  --port 8080 \
  -c 8192 \
  -ngl 999
```

PowerShell equivalent:

```powershell
llama-server `
  -hf Qwen/Qwen2.5-Coder-7B-Instruct-GGUF:Q4_K_M `
  --alias qwen2.5-coder-7b-instruct-q4_k_m `
  --host 127.0.0.1 `
  --port 8080 `
  -c 8192 `
  -ngl 999
```

Smoke-test the local server before starting LightningArena:

```bash
curl --noproxy '*' http://127.0.0.1:8080/v1/models
```

PowerShell:

```powershell
Invoke-RestMethod http://127.0.0.1:8080/v1/models
```

For a stronger API check:

```bash
curl --noproxy '*' http://127.0.0.1:8080/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "qwen2.5-coder-7b-instruct-q4_k_m",
    "messages": [{"role": "user", "content": "Say OK only."}],
    "max_tokens": 8
  }'
```

PowerShell:

```powershell
$body = @{
  model = "qwen2.5-coder-7b-instruct-q4_k_m"
  messages = @(@{ role = "user"; content = "Say OK only." })
  max_tokens = 8
} | ConvertTo-Json -Depth 5

Invoke-RestMethod `
  -Method Post `
  -Uri http://127.0.0.1:8080/v1/chat/completions `
  -ContentType "application/json" `
  -Body $body
```

Daily startup from Linux/WSL uses two shells because `llama-server` stays in the
foreground.

```bash
# Shell 1
"$HOME/Models/qwen/start-qwen-llama-server.sh"
```

```bash
# Shell 2
curl --noproxy '*' http://127.0.0.1:8080/v1/models
docker compose up
```

Daily startup from PowerShell also uses two shells:

```powershell
# Shell 1
& "$env:USERPROFILE\Models\qwen\start-qwen-llama-server.ps1"
```

```powershell
# Shell 2
Invoke-RestMethod http://127.0.0.1:8080/v1/models
docker compose up
```

For detached LightningArena containers, run this in Shell 2 after the model server is
already running:

```bash
docker compose up -d
```

When LightningArena runs through Docker Compose, containers reach the host Qwen service
through `host.docker.internal`, so `.env` should contain the container-facing
URL below. The Compose file maps `host.docker.internal` to Docker's
`host-gateway` for native Linux while remaining compatible with Docker Desktop
and WSL.

```bash
ARENA_AI_PROVIDER=openai_compatible
ARENA_AI_BASE_URL=http://host.docker.internal:8080/v1
ARENA_AI_API_KEY=sk-no-key-required
ARENA_AI_MODEL=qwen2.5-coder-7b-instruct-q4_k_m

ARENA_AI_QWEN_BASE_URL=http://host.docker.internal:8080/v1
ARENA_AI_QWEN_API_KEY=sk-no-key-required
ARENA_AI_QWEN_MODEL=qwen2.5-coder-7b-instruct-q4_k_m
```

Restart the API after changing `.env`:

```bash
docker compose up -d api
```

When LightningArena runs through Docker Compose, keep host model URLs configured with
`host.docker.internal` so containers can reach the host service.

Stop foreground `docker compose up` with `Ctrl+C`. Stop the local Qwen service
with:

```bash
pkill -f "llama-server.*qwen2.5-coder-7b-instruct-q4_k_m" || true
```

PowerShell:

```powershell
& "$env:USERPROFILE\Models\qwen\stop-qwen-llama-server.ps1"
```

References: [Qwen GGUF quickstart](https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF),
[llama.cpp releases](https://github.com/ggml-org/llama.cpp/releases), and
[llama-server docs](https://www.mintlify.com/ggml-org/llama.cpp/inference/server).

Real secrets belong in `.env` or deployment environment variables. The repository
ignores `.env` and `.env.*`, with explicit exceptions for the safe placeholder
templates `.env.example` and `.env.prod.example`.

## CI/CD Deployment

LightningArena includes GitHub Actions for pull-request checks and server deployment:

- `.github/workflows/ci.yml` runs backend lint/tests and frontend build/tests
  for pull requests and `master` pushes that include code or configuration
  changes. Documentation-only changes (`*.md`, `docs/**`, `specs/**`) are
  ignored.
- `.github/workflows/deploy.yml` publishes images and restarts production on
  manual dispatch. Automatic rollout on code pushes to `master` requires the
  repository variable `ARENA_AUTO_DEPLOY=true`. Leave it unset until the server
  environment, registry and data migration have been verified.

Use `.env` as the runtime environment filename in both places. Locally, copy
`.env.example` to `.env`; on the server, copy `.env.prod.example` to
`/opt/projects/lightningarena/.env` and edit real secrets there. A separate `.env.dev` is not
required for the normal local-plus-server workflow.

Full deployment steps are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
The API image serves the production Vite build with gzip compression, one-year
immutable caching for hashed `/assets/*` files, and revalidation for the HTML
entrypoint. A ready-to-adapt HTTPS reverse-proxy example is included at
[`deploy/nginx/lightningarena.conf.example`](deploy/nginx/lightningarena.conf.example).

## Safety Model

- Hidden testcase input, expected output, and actual output are never included in
  AI prompts.
- Hidden testcase content is available only through admin-only testcase and draft
  review screens.
- Normal users can explain and review only their own submissions; admins can
  access all submissions through server-side role checks.
- Public registration always creates a normal `user`; administrator accounts are
  bootstrapped from a trusted shell or managed by an existing admin.
- Password recovery is admin-assisted for now: users who forget passwords contact
  an administrator, who can set a temporary password. Password changes increment
  the user's token version so existing access and refresh tokens are rejected.
- Login sessions use a short-lived access JWT and a longer refresh JWT. By
  default, access tokens last 12 hours and refresh tokens last 30 days; the
  frontend stores both and refreshes the access token once when an authenticated
  request returns 401.
- All judging requires Docker. The legacy setting
  `ARENA_ALLOW_UNSAFE_LOCAL_EXECUTION` has no effect. Install the wheel with
  `[platform]` for the OJ, or use `uv sync --extra dev` for development.
- Production submissions require the Redis Streams worker path. Inline judge
  fallback is limited to `ARENA_DEBUG=true` or an explicit
  `ARENA_JUDGE_INLINE_FALLBACK=true` local override.
- Judge workers supervise each task in a separate child process. This protects
  the worker parent from Docker API or database call hangs, while Docker remains
  the actual sandbox boundary for untrusted user code.
- In Docker Compose, the API service also mounts the Docker socket so the
  admin-only Problem Authoring Agent can sandbox-check official draft solutions
  before approval or after an admin edit/revalidation pass. Multi-language
  drafts are checked per official solution language before they can be approved.
  Dual-mode drafts can validate ACM stdin/stdout and function JSON views from
  the same logical testcase metadata.
- Sandbox containers run with network disabled, memory limits, pid limits,
  dropped capabilities, `no-new-privileges`, non-root execution, output
  truncation, timeout kill, and cleanup on the normal executor path. If the
  worker parent hard-kills a stuck judge child, the child may not reach Docker
  cleanup code, so production operations should monitor and clean residual
  `lightningarena-judge-*` containers.

## Seeded Curriculum

The bundled seed data is now large enough for sustained interview practice:

- **Hot 100 interview track:** all 100 canonical Hot 100 problems, using
  original LightningArena statements and deterministic cases for linked-list, tree,
  design, and multi-answer tasks.
- **Function-mode classics:** Two Sum, Add Two Numbers, Longest Substring
  Without Repeating Characters, Valid Parentheses, Alien Dictionary, and
  Two-Car Parking Lot include starter frames, and every seeded problem now has a
  displayable, executable Python official solution.
- **LeetCode-style node tasks:** Hot 100 linked-list and binary-tree function
  starters expose `head`, `root`, `p`, and `q` node objects across Python, C++,
  Java, JavaScript, TypeScript, Go, and C. Stored testcase input/output remains
  JSON arrays; the judge wrapper converts those arrays to nodes and serializes
  returned nodes back to the public sample format.
- **Expanded deterministic cases:** seed import gives each problem at least two
  public cases plus category-sensitive hidden coverage: 30+ hidden cases for
  ordinary array/string/DP/graph/tree/list problems, 20+ for design and AI/ML
  tasks, and 15+ for high-output combination problems.
- **Localized explanations:** seed problem details include bilingual public
  sample explanations, and seeded Python official solutions expose real
  bilingual approach notes instead of generated placeholder text.
- **AI/ML algorithm exercises:** Logistic Regression Sigmoid, KNN Majority Vote,
  KMeans One Iteration, Scaled Dot-Product Attention, Softmax Cross Entropy, and
  Attention Mask Apply.

Function mode supports Python, C++, Java, JavaScript, TypeScript, Go, and selected
C wrappers for seeded function tasks. ACM mode remains available for every
problem and language. The public solution API can still be queried by the active
editor language; when that language has no official solution, it falls back to
the Python official solution and returns `language: "python"`. The judge runtime
includes Python `numpy==2.2.6` and CPU `torch==2.7.1+cpu` for AI algorithm
exercises.

## Architecture

The diagram below describes the current OJ and authoring services. See the
[SDK design](docs/architecture/core-design.md) for SDK module boundaries.

```mermaid
flowchart LR
  Browser[React UI] --> API[FastAPI API]
  API --> DB[(PostgreSQL)]
  API --> Redis[(Redis Streams)]
  Redis --> Worker[Judge Worker]
  Redis --> AgentWorker[Agent Worker]
  Worker --> Sandbox[Docker Sandbox]
  AgentWorker --> Sandbox
  AgentWorker --> AI[OpenAI-compatible AI Provider]
  Worker --> Bus[Redis Pub/Sub]
  Bus --> API
  API --> Browser
  API --> AI
```

Key flows:

- **Run and submit:** the API persists submissions, enqueues judge work in Redis
  Streams, and returns fast status while the worker executes code in Docker.
  Public sample runs are stored as run-only records and do not affect problem
  submission or acceptance-rate counters.
- **Realtime feedback:** worker events are published through Redis and surfaced
  to the browser through WebSocket-first status updates, with polling fallback
  where needed.
- **Function mode:** service wrappers convert typed JSON-style function inputs
  into executable language-specific harnesses, including node-object adapters
  for seeded linked-list and binary-tree tasks, while ACM mode keeps raw
  stdin/stdout execution available.
- **AI assistance:** the API builds prompts from public samples, verdicts, user
  code, and safe summaries. Hidden testcase content remains behind admin-only
  routes and is excluded from learner-side AI prompts.
- **Admin authoring:** Redis-backed planning, authoring, testcase critique,
  solution critique, deterministic validation, mutation testing, independent
  evaluation, targeted repair, and human calibration all run behind server-side
  role checks. Run/step traces and aggregate quality metrics remain inspectable.

Core engineering stack:

- Backend: Python 3.11+, FastAPI, SQLAlchemy 2.0, Pydantic v2, Alembic,
  PostgreSQL, Redis Streams.
- Judge: Docker sandbox worker with async queueing, parent/child task watchdog,
  active-task markers, retries, dead-letter handling, and duplicate-task
  protection.
- Frontend: React, TypeScript, Vite, Tailwind CSS, Monaco Editor, TanStack
  Query, Zustand, Zod, xterm, Shiki, React Flow, DOMPurify, marked, and Pretext
  text measurement.
- Tooling: `uv`, `ruff`, `pytest`, `npm`, Vitest, Docker Compose, GitHub
  Actions, container registry.

## Project Layout

```text
lightningarena/ Python SDK, arena CLI, shared judge and examples
backend/
  ai/           AI provider config, prompts, response schemas
  api/          FastAPI routes
  core/         settings, database, security, logging
  models/       SQLAlchemy models
  schemas/      Pydantic API schemas
  scripts/      seed/admin/repair utilities
  services/     business logic, judging, function wrappers
  worker/       judge worker
frontend/
  src/
    components/
    lib/
    stores/
    main.tsx
tests/          backend tests
deploy/         production reverse-proxy examples
docs/           product guides, SDK design, data contracts, decisions and acceptance plans
specs/          historical OJ requirements and plans
```

## Quality Gate

Run these before handing off substantial changes:

```bash
uv run ruff check .
uv run pytest
(cd frontend && npm run build)
(cd frontend && npm test)
```

When judge, worker, WebSocket/SSE, sandbox, or real submission behavior changes, also
run:

```bash
docker compose up --build -d api worker
```

The full manual acceptance checklist lives in
[`docs/ACCEPTANCE_HARNESS.md`](docs/ACCEPTANCE_HARNESS.md).

## Known Limits

- Monaco and some Shiki grammars remain large lazy chunks. The problem library
  preloads the initial workbench modules on user intent or safe browser idle time,
  while slow/data-saving connections keep strict on-demand loading.
- C function-mode wrappers cover only simpler seeded signatures today; use ACM
  mode for C on matrix/string-heavy AI tasks until those wrappers are expanded.
- MLE classification depends on Docker runtime exit behavior.
- AI quality depends on the configured OpenAI-compatible model and prompt
  behavior.
- The initial Alembic migration is a baseline for the current schema and should
  be validated against any existing production database before rollout.
