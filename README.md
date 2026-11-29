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
