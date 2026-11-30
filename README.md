# Career Coach Agents

A multi-agent AI career coaching and job-matching platform built with **FastAPI**, **LangGraph**, **Chroma**, **SQLite / PostgreSQL**, and a **React 19 + TypeScript** interface.

Designed for end-to-end engineering rigor: multi-source RAG, deterministic + LLM ATS resume auditing with anti-fabrication guardrails, Human-in-the-Loop (`👍` / `👎`) operational memory, PII redaction, prompt-injection quarantine, token/cost telemetry, Langfuse tracing, and automated **LLM-as-a-Judge** evaluations.

> Architecture details, ADRs, and AWS deployment blueprint: [docs/architecture.md](./docs/architecture.md)  
> Product vision, JTBD, and User Stories: [docs/jtbd_and_user_stories_career_coach_en.md](./docs/jtbd_and_user_stories_career_coach_en.md)

---

## Key Capabilities

1. **Multi-Agent Orchestration (`src/agents/career_coach/`)**
   - **Router Node:** Classifies intent across 4 specialists (`job-hunter`, `gaps-guide`, `interview-coach`, `cover-letter`) with structured output and workspace shortcut support.
   - **Revisor Gate:** Inline verification layer checking that Study Guide links exist in retrieved RAG metadata, raw PII never leaks into logs/previews, and injection directives remain neutralized.
2. **Multi-Source RAG & Public ATS Ingestion (`src/ingestion/`, `src/rag/`)**
   - Collects structured JSON job listings from public **Greenhouse**, **Lever**, **Ashby**, and **Remotive** endpoints (no fragile HTML scraping), normalizes work-model contradictions, and maintains a frozen snapshot (`data/snapshots/jobs_snapshot.json`) for deterministic evals.
   - Indexes three isolated Chroma collections (`jobs`, `courses`, `rubrics`) using local embeddings (`EMBEDDING_PROVIDER=local`) with zero paid API dependency.
3. **ATS Resume Checker (`src/ats/`)**
   - Parses real `.pdf` (`pypdf`), `.docx` (`docx2txt`), and `.txt` uploads via `POST /career/ats/check`.
   - Enforces anti-fabrication rules: missing job keywords are blocked from resume rewrite suggestions and routed to the Study Plan instead.
4. **Operational Memory & Responsible AI (`src/storage/`, `src/security/`)**
   - Explicit `👎` rejection reasons immediately create user-isolated `LearnedRule` entries; reasonless skips track `WeakSignalRecord`s and promote a rule automatically only after 3 recurrences.
   - Deterministic PII masking (`CPF`, `EMAIL`, `PHONE`, `ADDRESS`) and prompt-injection detection (`scan_prompt_injection`) protect logs, memory, and rankings.
5. **Observability, Cost Telemetry & Evals (`src/core/telemetry.py`, `evals/`)**
   - Tracks tokens, latency, and estimated USD cost per agent alongside optional Langfuse tracing.
   - Evaluates outputs against 9 markdown rubrics (including `grounding_no_fabrication`, `verified_links_only`, `constraint_adherence`, and `injection_resistance`) via `evals/run_career_evals.py`.

---

## Quickstart (Zero-Cost Local Development with Ollama)

### Prerequisites

- Python 3.12+ and [`uv`](https://docs.astral.sh/uv/)
- Node.js 22+ or [`bun`](https://bun.sh/)
- [Ollama](https://ollama.com/) with a local model (e.g., `ollama pull qwen2.5:7b`) — or set `ANTHROPIC_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` in `.env`

### 1. Configure Environment & Ingest Frozen RAG Data

```bash
cp .env.example .env
uv sync
uv run python scripts/ingest_data.py --from-snapshot
```

### 2. Start the FastAPI Agent Service

```bash
uv run python src/run_service.py
```

The API runs on `http://localhost:8080` (OpenAPI docs at `http://localhost:8080/docs`, health check at `http://localhost:8080/health`).

### 3. Start the React Frontend

```bash
cd frontend
bun install   # or npm install
bun run dev   # or npm run dev
```

Open `http://localhost:3000`.

---

## Docker Compose (Full Stack)

```bash
cp .env.example .env
docker compose up --build
```

- **Frontend (Nginx + Vite bundle):** `http://localhost:3000`
- **FastAPI Agent Service:** `http://localhost:8080`
- **PostgreSQL (LangGraph checkpointer & store):** `localhost:5432`

---

## Testing, Linting & LLM-as-a-Judge Evals

```bash
# Python lint and static type checking
uv run ruff check src evals tests scripts
uv run pyrefly check

# Automated unit & API test suite (deterministic, zero network calls)
uv run pytest -v

# Frontend TypeScript check & production build
cd frontend && bun run lint && bun run build

# End-to-end LLM-as-a-Judge evaluation over the Career Coach dataset
uv run python -m evals.run_career_evals --dataset evals/datasets/career_coach_dataset.json
```

---

## Project Status: Implemented vs. What Remains

### Implemented (V1 — Verified Offline)

- **Multi-agent LangGraph (`src/agents/career_coach/`):** `sanitize_input -> router -> [job-hunter | gaps-guide | interview-coach | cover-letter] -> revisor` graph wired as `DEFAULT_AGENT`.
- **Multi-source RAG & Ingestion (`src/ingestion/`, `src/rag/`):** Async collectors for Greenhouse, Lever, Ashby, and Remotive JSON APIs, work-model contradiction detection, frozen snapshot (`data/snapshots/jobs_snapshot.json`), and 3 isolated Chroma collections (`jobs`, `courses`, `rubrics`).
- **ATS Resume Checker (`src/ats/`):** Real `.pdf`, `.docx`, and `.txt` text extraction, structure health checks, and anti-fabrication guardrails blocking skills missing from the original resume.
- **Operational Memory & Security (`src/storage/`, `src/security/`):** Persistent async SQLite (`CareerDB`) isolated per `user_id` with 3-skip weak signal promotion, deterministic PII redaction (`CPF`, `EMAIL`, `PHONE`, `ADDRESS`), and prompt-injection quarantine.
- **FastAPI REST API & Telemetry (`src/service/career_routes.py`, `src/core/telemetry.py`):** Typed camelCase endpoints (`/career/*`), CORS middleware, Langfuse tracing, and token/latency/USD cost tracking.
- **React 19 + TypeScript UI (`frontend/`) & Docker (`compose.yaml`):** Kanban board, slide-over job drawer, ATS checker, specialist coach chat, and Preferences & Memory drawer wired to FastAPI via `frontend/src/api/careerApi.ts`.
- **Automated Tests & Domain Evals (`tests/career/`, `evals/`):** 150 passing pytest tests (`USE_FAKE_MODEL=true`, `EMBEDDING_PROVIDER=fake`), 9 LLM-as-a-Judge rubrics, and a 15-case Career Coach evaluation dataset.

### Remaining Live Verification (V1 Polish)

- End-to-end local run against live **Ollama (`qwen2.5:7b`)** (or `ANTHROPIC_API_KEY`) and local Chroma ONNX embeddings to validate JSON structured output reliability under real model inference.
- Live ingestion sync (`uv run python scripts/ingest_data.py --live`) against public Greenhouse, Lever, Ashby, and Remotive boards.
- Live LLM-as-a-Judge benchmark run (`evals/run_career_evals.py`) generating scored reports under `evals/reports/`.
- Browser walkthrough verifying all UI flows against FastAPI and surfacing an explicit offline banner when the backend is unavailable.
- Full-stack container smoke test via `docker compose up --build`.

### Planned Roadmap (V2)

- Multi-step tool-calling loops inside specialist agents and an LLM-driven self-correction pass in `revisor_node`.
- Voice mock interview mode (`STT -> LLM -> TTS` pipeline or native speech-to-speech APIs).
- Knowledge Graph (Neo4j or FalkorDB) for multi-hop skill prerequisites and learning tracks.
- Multi-user authentication (OAuth2) and AWS production deployment (ECS Fargate, RDS PostgreSQL, Amazon Bedrock, Secrets Manager).
