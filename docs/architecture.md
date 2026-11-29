# Career Coach Agents — System Architecture & Decisions

## Overview

Career Coach Agents is a multi-agent AI career coaching and job-matching platform built with Python, FastAPI, LangGraph, Chroma, SQLite/PostgreSQL, and a React 19 + TypeScript frontend.

It implements all 9 user stories defined in [jtbd_and_user_stories_career_coach_en.md](./jtbd_and_user_stories_career_coach_en.md):

- Hard-constraint job ranking and verifiable requirement counts (`X of Y requirements`, zero arbitrary percentages)
- Human-in-the-Loop (`👍` / `👎`) operational memory isolated per `user_id`, including a 3-skip recurrence rule for weak signals
- Deterministic + LLM-assisted ATS resume diagnostics (PDF/DOCX/TXT) with anti-fabrication guardrails
- Multi-collection RAG across public ATS job listings, verified learning resources, and role interview rubrics
- Deterministic PII masking (CPF, email, phone, street address) and prompt-injection isolation before logs, storage, or evaluation
- Token usage, latency, and estimated USD cost telemetry alongside Langfuse tracing and LLM-as-a-Judge evaluation suites

---

## System Architecture

```mermaid
flowchart TD
    UI["React + TypeScript UI (Kanban, ATS Checker, Coach Chat, Preferences & Memory)"] -->|HTTP / Multipart| API["FastAPI Service (Bearer Auth, CORS, Pydantic Contracts)"]

    subgraph Ingestion["Ingestion Pipeline (src/ingestion)"]
        ATS["Public ATS JSON APIs (Greenhouse, Lever, Ashby, Remotive)"] --> NORM["Normalizer + Contradiction & Injection Scanner"]
        CATALOG["Verified Courses JSON + Interview Rubrics JSON/MD"] --> NORM
        NORM --> SNAP["Frozen Snapshot (data/snapshots/jobs_snapshot.json)"]
        NORM --> CHROMA[("Chroma Vector DB (jobs, courses, rubrics)")]
    end

    API --> SEC["Security Layer (src/security: PII Masking + Prompt Injection Guard)"]
    API --> ATS_MOD["ATS Checker (src/ats: pypdf/docx2txt + Anti-Fabrication)"]
    API --> DB[("CareerDB (SQLite aiosqlite: Profiles, Kanban, Memory Rules, Telemetry)")]

    SEC --> GRAPH["LangGraph: career-coach (src/agents/career_coach)"]

    subgraph MultiAgent["Multi-Agent Workflow"]
        SAN["sanitize_input"] --> ROUTER["Router Node (Structured Intent Classification)"]
        ROUTER --> JH["Job Hunter (Hybrid Search + Hard Constraints)"]
        ROUTER --> SG["Study Guide (Verified Catalog URLs Only)"]
        ROUTER --> IC["Interview Coach (Rubrics RAG + Real Projects)"]
        ROUTER --> CL["Cover Letter Writer (Grounded in Resume Only)"]
        JH --> REV["Revisor Gate (URL, PII & Injection Verification)"]
        SG --> REV
        IC --> REV
        CL --> REV
    end

    GRAPH --> SAN
    JH <--> CHROMA
    SG <--> CHROMA
    IC <--> CHROMA
    JH <--> DB
    REV --> TEL["CostTelemetryCallbackHandler + Langfuse"]
    TEL --> EVALS["LLM-as-a-Judge Runner (evals/run_career_evals.py)"]
```

---

## Request Sequence (Coach Chat & Guardrails)

```mermaid
sequenceDiagram
    participant U as Candidate (React UI)
    participant F as FastAPI (/career/coach/message)
    participant S as Security (PII + Injection)
    participant R as LangGraph Router
    participant SP as Specialist Agent
    participant V as Chroma + CareerDB
    participant RV as Revisor Gate

    U->>F: POST /career/coach/message (userId, threadId, message, selectedJobId)
    F->>S: sanitize_input_node (mask_pii + scan_prompt_injection)
    S->>R: router_node (explicit UI shortcut or structured LLM intent)
    R->>SP: Dispatch to job-hunter | gaps-guide | interview-coach | cover-letter
    SP->>V: Retrieve verified jobs, course URLs, rubrics, and candidate projects
    V-->>SP: Grounded context + metadata
    SP->>RV: Draft response + retrieved_context + structured_payload
    RV->>RV: Audit URL grounding, zero raw PII, injection neutrality
    RV-->>F: Final AIMessage + CostTelemetryCallbackHandler record
    F-->>U: CoachMessage (camelCase JSON matching frontend TypeScript types)
```

---

## API & Data Contracts

All Career Coach contracts live in [src/schema/career.py](../src/schema/career.py) using `CamelModel` (`alias_generator=to_camel`) so FastAPI serializes directly to the TypeScript interfaces in [frontend/src/types/career.ts](../frontend/src/types/career.ts).

| Endpoint | Purpose |
| :--- | :--- |
| `GET /career/workspace/{user_id}` | Returns profile, ranked jobs, quarantined injection jobs, Kanban stages, memory rules, weak signals, latest ATS diagnosis, rubrics, and telemetry |
| `PUT /career/profile/{user_id}/constraints` | Updates hard constraints (`workModel`, `seniority`, `requiredStack`, `minSalaryUsd`) and re-ranks jobs |
| `POST /career/jobs/{user_id}/external` | Parses and scans an external job description, persists it, and flags prompt injection |
| `PATCH /career/jobs/{user_id}/{job_id}/stage` | Moves a job across Kanban columns (`recommended`, `saved`, `applied`, `in_progress`) |
| `POST /career/jobs/{user_id}/{job_id}/reject` | Records `👎` feedback; creates an immediate rule if `reasonId` is given, or promotes after 3 similar skips without a reason |
| `DELETE /career/memory/{user_id}/{rule_id}` | Removes a learned operational memory rule for that user |
| `POST /career/ats/check` | Accepts multipart PDF/DOCX/TXT upload + target job, masks PII, enforces anti-fabrication, and persists diagnosis |
| `POST /career/coach/message` | Executes the `career-coach` LangGraph graph with thread memory, Langfuse tracing, and token/cost telemetry |
| `GET /career/telemetry/summary` | Returns aggregated runs, input/output tokens, estimated USD cost, and average latency per agent |
| `POST /career/ingestion/sync` | Webhook-ready sync endpoint (`live=false` snapshot or `live=true` public ATS APIs) |

---

## Architectural Decision Records (ADRs)

### ADR-001: Chroma Vector Store + Metadata Filtering in V1 vs. Neo4j Graph DB in V2

- **Decision:** Use Chroma with 3 isolated collections (`jobs`, `courses`, `rubrics`) and deterministic metadata filtering in V1, deferring Neo4j/FalkorDB to V2.
- **Rationale:** At V1 scale (tens to low thousands of jobs and curated resources), Chroma metadata filters (`work_model`, `seniority`, `prompt_injection_flagged=False`) paired with vector similarity deliver fast, zero-ops hybrid retrieval. A graph database becomes justified in V2 when modeling multi-hop skill prerequisite paths across large academic or enterprise catalogs.

### ADR-002: Public ATS JSON Endpoints + Frozen Snapshot vs. HTML Scraping

- **Decision:** Collect jobs from public JSON endpoints (Greenhouse, Lever, Ashby, Remotive) through `BaseIngestor` (`src/ingestion/collectors.py`) and freeze a deterministic copy in `data/snapshots/jobs_snapshot.json`.
- **Rationale:** Scraping HTML job boards breaks on DOM changes and triggers anti-bot blocks. Public ATS JSON APIs are free, structured, and reliable, while the frozen snapshot ensures offline unit tests and LLM-as-a-Judge evals run against an unchanging baseline.

### ADR-003: Provider-Agnostic LLM Layer with Zero-Cost Local Defaults

- **Decision:** Route all LLM creation through `src/core/llm.py` (`get_model`, `get_deterministic_model`) and `evals/evaluator.py` (`resolve_judge_model`), defaulting local development to Ollama (`qwen2.5:7b`) and local Chroma embeddings, while preserving drop-in support for Anthropic Claude, Groq, OpenRouter, OpenAI, Google, and AWS Bedrock.
- **Rationale:** Enables zero-cost local development and repeatable CI testing (`USE_FAKE_MODEL=true` and `EMBEDDING_PROVIDER=fake`) while allowing production teams to switch to Claude (`ANTHROPIC_API_KEY`) or Bedrock via environment variables alone.

### ADR-004: Deterministic Security Boundaries Before Persistence and Telemetry

- **Decision:** Run `mask_pii()` (`src/security/pii.py`) and `scan_prompt_injection()` (`src/security/injection.py`) deterministically in Python before storing ATS diagnoses, telemetry metadata, or passing external job text to any model.
- **Rationale:** Regex-based PII redaction (CPF, email, phone, street address) and structural untrusted-data wrapping (`<target_job policy="...">`) enforce privacy and injection isolation regardless of which LLM provider is active.

---

## AWS Production Deployment Blueprint

When moving from local Docker Compose to AWS:

1. **Compute:** Package `docker/Dockerfile.service` on **Amazon ECS (Fargate)** behind an Application Load Balancer; serve `docker/Dockerfile.frontend` static Vite assets from **Amazon S3 + CloudFront** (or ECS).
2. **State & Memory:** Point `DATABASE_TYPE=postgres` to **Amazon RDS for PostgreSQL** (storing both LangGraph checkpoints/stores and application state).
3. **Models:** Set `USE_AWS_BEDROCK=true` to run Claude models inside AWS IAM boundaries via `langchain-aws`, or store `ANTHROPIC_API_KEY` and `AUTH_SECRET` in **AWS Secrets Manager**.
4. **Scheduled Ingestion:** Trigger `POST /career/ingestion/sync?live=true` on a cron schedule using **Amazon EventBridge Scheduler** or an **n8n** workflow authenticated with the Bearer token.
5. **Observability:** Enable `LANGFUSE_TRACING=true` alongside CloudWatch logs (with PII already redacted at the application boundary).
