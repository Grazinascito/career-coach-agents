"""REST API contracts for Career Coach workspace, Kanban, ATS checker, memory, and telemetry."""

from __future__ import annotations

import logging
import time
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from langchain_core.messages import HumanMessage
from langchain_core.runnables import RunnableConfig
from langfuse.langchain import (
    CallbackHandler as LangfuseCallbackHandler,  # type: ignore[import-untyped]
)

from agents import get_agent
from ats.checker import run_ats_diagnosis
from ats.parser import extract_resume_text
from core.settings import settings
from core.telemetry import CostTelemetryCallbackHandler
from ingestion.collectors import collect_all_sources
from ingestion.normalizer import normalize_external_text
from rag.vectorstore import get_vector_store
from schema.career import (
    AtsDiagnosisReport,
    CoachChatRequest,
    CoachMessage,
    ExternalJobCreateRequest,
    ExternalJobCreateResponse,
    HardConstraints,
    JobListing,
    RankedJobResult,
    RejectJobRequest,
    RejectJobResponse,
    StageUpdateRequest,
    TelemetrySummary,
    WorkspaceStateResponse,
)
from storage.career_db import get_career_db, rank_jobs_with_guardrails

logger = logging.getLogger(__name__)

career_router = APIRouter(prefix="/career", tags=["career"])


async def _build_workspace_state(user_id: str) -> WorkspaceStateResponse:
    db = get_career_db()
    store = get_vector_store()

    profile = await db.get_profile(user_id)
    catalog_jobs, external_jobs = await db.list_jobs(user_id)
    job_stages, in_progress_labels, hidden_ids = await db.get_job_stages(user_id)
    learned_rules = await db.list_learned_rules(user_id)
    weak_signals = await db.list_weak_signals(user_id)
    saved_diagnosis = await db.get_latest_ats_diagnosis(user_id)
    telemetry = await db.get_telemetry_summary(user_id)

    ranked_catalog, quarantined_jobs, filtered_count = rank_jobs_with_guardrails(
        jobs=catalog_jobs,
        constraints=profile.constraints,
        learned_rules=learned_rules,
        hidden_job_ids=hidden_ids,
        user_id=user_id,
    )

    hidden_set = set(hidden_ids)
    manual_ranked = [
        RankedJobResult(
            job=job,
            met_count=job.met_requirements_count,
            total_count=job.total_requirements_count,
            demoted_by_rule=None,
            contradiction_detected=False,
        )
        for job in external_jobs
        if job.id not in hidden_set
    ]

    all_jobs = [
        j
        for j in [*external_jobs, *catalog_jobs]
        if not j.prompt_injection_flagged and j.id != "job_prompt_injection_attack"
    ]

    return WorkspaceStateResponse(
        profile=profile,
        ranked_jobs=[*manual_ranked, *ranked_catalog],
        quarantined_jobs=quarantined_jobs,
        filtered_out_by_constraints_count=filtered_count,
        all_jobs=all_jobs,
        job_stages=job_stages,
        in_progress_labels=in_progress_labels,
        learned_rules=learned_rules,
        weak_signals=weak_signals,
        hidden_job_ids=hidden_ids,
        saved_diagnosis=saved_diagnosis,
        interview_questions=store.list_all_rubrics(),
        telemetry=telemetry,
    )


@career_router.get("/workspace/{user_id}", response_model=WorkspaceStateResponse)
async def get_workspace(user_id: str) -> WorkspaceStateResponse:
    return await _build_workspace_state(user_id)


@career_router.put("/profile/{user_id}/constraints", response_model=WorkspaceStateResponse)
async def update_constraints(
    user_id: str, constraints: HardConstraints
) -> WorkspaceStateResponse:
    db = get_career_db()
    await db.update_constraints(user_id, constraints)
    return await _build_workspace_state(user_id)


@career_router.post("/jobs/{user_id}/external", response_model=ExternalJobCreateResponse)
async def add_external_job(
    user_id: str, body: ExternalJobCreateRequest
) -> ExternalJobCreateResponse:
    db = get_career_db()
    profile = await db.get_profile(user_id)
    job, injection_detected = normalize_external_text(
        raw_text=body.raw_text,
        candidate_skills=profile.skills,
        source_url=body.source_url,
        override_title=body.override_title,
        override_company=body.override_company,
    )
    await db.add_external_job(user_id, job, body.stage)
    stage_label = {
        "recommended": "Recommended",
        "saved": "Saved",
        "applied": "Applied",
        "in_progress": "In Progress",
    }[body.stage]
    notice = (
        f'Added "{job.title}" to {stage_label} (suspicious hidden text was stripped).'
        if injection_detected
        else f'Added "{job.title}" ({job.company}) to {stage_label}.'
    )
    return ExternalJobCreateResponse(
        job=job, injection_detected=injection_detected, notice=notice
    )


@career_router.patch("/jobs/{user_id}/{job_id}/stage")
async def update_job_stage(
    user_id: str, job_id: str, body: StageUpdateRequest
) -> dict[str, str]:
    db = get_career_db()
    job = await db.get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=f"Job {job_id} not found")
    await db.set_job_stage(user_id, job_id, body.stage, body.in_progress_label)
    stage_label = {
        "recommended": "Recommended",
        "saved": "Saved",
        "applied": "Applied",
        "in_progress": "In Progress",
    }[body.stage]
    return {
        "status": "ok",
        "notice": f'Moved "{job.title}" ({job.company}) to {stage_label}.',
    }


@career_router.post("/jobs/{user_id}/{job_id}/reject", response_model=RejectJobResponse)
async def reject_job(
    user_id: str, job_id: str, body: RejectJobRequest
) -> RejectJobResponse:
    db = get_career_db()
    job = await db.get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=f"Job {job_id} not found")
    if body.reason_id is not None:
        return await db.reject_job_with_reason(user_id, job, body.reason_id)
    return await db.reject_job_without_reason(user_id, job)


@career_router.post("/jobs/{user_id}/restore-hidden", response_model=WorkspaceStateResponse)
async def restore_hidden_jobs(user_id: str) -> WorkspaceStateResponse:
    db = get_career_db()
    await db.restore_hidden_jobs(user_id)
    return await _build_workspace_state(user_id)


@career_router.delete("/memory/{user_id}/{rule_id}", response_model=WorkspaceStateResponse)
async def delete_memory_rule(user_id: str, rule_id: str) -> WorkspaceStateResponse:
    db = get_career_db()
    deleted = await db.delete_learned_rule(user_id, rule_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Rule {rule_id} not found")
    return await _build_workspace_state(user_id)


@career_router.post("/ats/check", response_model=AtsDiagnosisReport)
async def check_ats_resume(
    user_id: Annotated[str, Form()],
    resume_file_name: Annotated[str, Form()] = "resume.pdf",
    resume_text: Annotated[str, Form()] = "",
    target_job_id: Annotated[str | None, Form()] = None,
    external_job_text: Annotated[str | None, Form()] = None,
    file: UploadFile | None = File(None),
) -> AtsDiagnosisReport:
    db = get_career_db()
    profile = await db.get_profile(user_id)
    parsed_resume = None
    effective_filename = resume_file_name
    effective_text = resume_text.strip()

    if file is not None and file.filename:
        raw_bytes = await file.read()
        effective_filename = file.filename
        parsed_resume = extract_resume_text(effective_filename, raw_bytes)
        if parsed_resume.text.strip():
            effective_text = parsed_resume.text
        elif not effective_text:
            effective_text = profile.raw_resume_text

    if not effective_text:
        effective_text = profile.raw_resume_text
    if not effective_text.strip():
        raise HTTPException(status_code=422, detail="Resume text could not be extracted.")

    target_job: JobListing | None = None
    if target_job_id and not (external_job_text and external_job_text.strip()):
        target_job = await db.get_job(target_job_id)

    report = await run_ats_diagnosis(
        resume_file_name=effective_filename,
        resume_text=effective_text,
        target_job=target_job,
        external_job_text=external_job_text,
        parsed_resume=parsed_resume,
    )
    return await db.save_ats_diagnosis(user_id, report)


@career_router.post("/coach/message", response_model=CoachMessage)
async def send_coach_message(body: CoachChatRequest) -> CoachMessage:
    db = get_career_db()
    agent = get_agent("career-coach")

    callbacks: list[Any] = [
        CostTelemetryCallbackHandler(user_id=body.user_id, agent_name="career-coach", db=db)
    ]
    if settings.LANGFUSE_TRACING:
        callbacks.append(LangfuseCallbackHandler())

    configurable: dict[str, Any] = {
        "thread_id": body.thread_id or str(uuid4()),
        "user_id": body.user_id,
        "selected_job_id": body.selected_job_id,
        "preferred_specialist": body.preferred_specialist,
        "extra_gaps": body.extra_gaps,
        "interview_mode": body.interview_mode,
        "cover_letter_tone": body.cover_letter_tone,
        "active_question_id": body.active_question_id,
    }
    config = RunnableConfig(
        configurable=configurable,
        metadata={"user_id": body.user_id, "agent_id": "career-coach"},
        callbacks=callbacks,
    )

    started = time.perf_counter()
    result = await agent.ainvoke(
        input={
            "messages": [HumanMessage(content=body.message)],
            "user_id": body.user_id,
            "selected_job_id": body.selected_job_id,
            "preferred_specialist": body.preferred_specialist,
            "extra_gaps": body.extra_gaps,
            "interview_mode": body.interview_mode,
            "cover_letter_tone": body.cover_letter_tone,
            "active_question_id": body.active_question_id,
        },
        config=config,
    )
    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)

    final_msg = result["messages"][-1]
    kwargs = getattr(final_msg, "additional_kwargs", {}) or {}
    agent_id = kwargs.get("agent_id") or result.get("route") or "job-hunter"
    routing_note = kwargs.get("routing_note") or result.get("routing_note")
    payload = kwargs.get("payload") or result.get("structured_payload")

    # Record run-level fallback telemetry if the underlying model was FakeToolModel (no on_llm_end).
    if settings.USE_FAKE_MODEL or settings.DEFAULT_MODEL is None:
        await db.record_telemetry(
            run_id=str(uuid4()),
            user_id=body.user_id,
            agent_name=agent_id,
            model_name="fake",
            input_tokens=0,
            output_tokens=0,
            latency_ms=elapsed_ms,
            estimated_cost_usd=0.0,
        )

    return CoachMessage(
        id=f"msg_{int(time.time() * 1000)}",
        sender="specialist",
        agent_id=agent_id,
        routing_note=routing_note,
        text=str(final_msg.content),
        timestamp="Just now",
        payload=payload,
    )


@career_router.get("/telemetry/summary", response_model=TelemetrySummary)
async def get_telemetry_summary(user_id: str | None = None) -> TelemetrySummary:
    db = get_career_db()
    return await db.get_telemetry_summary(user_id=user_id)


@career_router.post("/ingestion/sync")
async def sync_ingestion(live: bool = False) -> dict[str, int]:
    db = get_career_db()
    store = get_vector_store()
    store.ensure_seeded()

    if live:
        live_jobs = await collect_all_sources()
        if live_jobs:
            await db.upsert_catalog_jobs(live_jobs)
            store.index_jobs(live_jobs)
        return {"jobs_synced": len(live_jobs)}

    catalog_jobs, _ = await db.list_jobs("camila_rocha")
    indexed = store.index_jobs(catalog_jobs)
    return {"jobs_synced": indexed}
