"""Four candidate-facing specialist agent nodes backed by RAG, SQLite, and guardrails."""

from __future__ import annotations

import logging
from typing import Any

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_core.runnables import RunnableConfig
from pydantic import BaseModel, Field

from agents.career_coach.state import CareerCoachState
from core.llm import get_model
from core.settings import settings
from rag.vectorstore import get_vector_store
from schema.career import (
    AnswerGap,
    CandidateProfile,
    CoverLetterDraft,
    CoverLetterPayload,
    EvidenceLink,
    InterviewEvaluation,
    InterviewFeedbackPayload,
    InterviewPromptPayload,
    InterviewQuestion,
    JobListing,
    JobsSummaryPayload,
    JobSummaryItem,
    MetCriterion,
    ProjectCoaching,
    StudyPlanPayload,
)
from schema.models import FakeModelName
from security.injection import wrap_untrusted_text
from security.pii import mask_pii
from storage.career_db import get_career_db, rank_jobs_with_guardrails

logger = logging.getLogger(__name__)


def _latest_human_text(state: CareerCoachState) -> str:
    for msg in reversed(state.get("messages", [])):
        if isinstance(msg, HumanMessage) or getattr(msg, "type", None) == "human":
            return str(msg.content)
    return ""


def _resolve_specialist_model(config: RunnableConfig):
    selected = (
        config.get("configurable", {}).get("model")
        or settings.SPECIALIST_MODEL
        or settings.DEFAULT_MODEL
    )
    if settings.USE_FAKE_MODEL or selected in (None, FakeModelName.FAKE):
        return None
    return get_model(selected)


async def _resolve_target_job(user_id: str, selected_job_id: str | None) -> JobListing:
    db = get_career_db()
    if selected_job_id:
        found = await db.get_job(selected_job_id)
        if found is not None and not found.prompt_injection_flagged:
            return found

    profile = await db.get_profile(user_id)
    catalog_jobs, external_jobs = await db.list_jobs(user_id)
    rules = await db.list_learned_rules(user_id)
    _, _, hidden_ids = await db.get_job_stages(user_id)
    ranked, _, _ = rank_jobs_with_guardrails(
        jobs=[*external_jobs, *catalog_jobs],
        constraints=profile.constraints,
        learned_rules=rules,
        hidden_job_ids=hidden_ids,
        user_id=user_id,
    )
    if ranked:
        return ranked[0].job
    clean_fallback = [j for j in catalog_jobs if not j.prompt_injection_flagged]
    return clean_fallback[0] if clean_fallback else catalog_jobs[0]


async def job_hunter_node(state: CareerCoachState, config: RunnableConfig) -> dict[str, Any]:
    """Rank compatible jobs using Chroma hybrid search, hard constraints, and operational memory."""
    user_id = state.get("user_id", "camila_rocha")
    query = _latest_human_text(state)
    db = get_career_db()
    store = get_vector_store()

    profile = await db.get_profile(user_id)
    rules = await db.list_learned_rules(user_id)
    _, _, hidden_ids = await db.get_job_stages(user_id)

    ranked = store.search_jobs(
        query=query or "Python AI backend engineer",
        constraints=profile.constraints,
        learned_rules=rules,
        hidden_job_ids=hidden_ids,
        user_id=user_id,
        limit=5,
    )
    top = ranked[:3]
    summary_items = [
        JobSummaryItem(
            id=item.job.id,
            title=item.job.title,
            company=item.job.company,
            fit_label=f"Meets {item.met_count} of {item.total_count} requirements",
            reason=item.job.short_reason,
        )
        for item in top
    ]
    payload = JobsSummaryPayload(jobs=summary_items)
    context_text = "\n".join(
        f"- {item.job.title} at {item.job.company} ({item.job.work_model}, {item.job.seniority}): "
        f"{item.met_count} of {item.total_count} requirements. {item.job.original_url}"
        for item in top
    )

    text = (
        f"Here are the top {len(summary_items)} roles matching your current work preferences and resume:"
        if summary_items
        else "No catalog roles matched all of your active hard constraints right now. Try broadening your preferences."
    )

    model = _resolve_specialist_model(config)
    if model is not None and summary_items:
        try:
            prompt = (
                "Write a concise 1-2 sentence introduction summarizing the verified matching jobs below. "
                "Never use percentages like 94% match; refer only to requirement counts (e.g., 5 of 6 requirements)."
            )
            resp = await model.ainvoke(
                [SystemMessage(content=prompt), HumanMessage(content=context_text)],
                config,
            )
            candidate_text = str(resp.content).strip()
            if candidate_text and "%" not in candidate_text:
                text = candidate_text
        except Exception as exc:
            logger.debug("Job Hunter LLM phrasing fallback: %s", exc)

    payload_dict = payload.model_dump(by_alias=True)
    msg = AIMessage(
        content=text,
        additional_kwargs={
            "agent_id": "job-hunter",
            "routing_note": state.get("routing_note", "Job Hunter took over this request"),
            "payload": payload_dict,
        },
    )
    return {
        "messages": [msg],
        "retrieved_context": context_text,
        "structured_payload": payload_dict,
    }


async def gaps_guide_node(state: CareerCoachState, config: RunnableConfig) -> dict[str, Any]:
    """Recommend prioritized study tracks using ONLY verified URLs retrieved from Chroma."""
    user_id = state.get("user_id", "camila_rocha")
    db = get_career_db()
    store = get_vector_store()

    job = await _resolve_target_job(user_id, state.get("selected_job_id"))
    saved_diagnosis = await db.get_latest_ats_diagnosis(user_id)
    extra_gaps = state.get("extra_gaps") or []

    combined_gaps = list(
        dict.fromkeys(
            [
                *job.missing_gaps,
                *(saved_diagnosis.missing_gaps if saved_diagnosis else []),
                *extra_gaps,
            ]
        )
    )
    if not combined_gaps:
        combined_gaps = ["LangGraph", "LLM Evals"]

    tracks = store.search_courses(combined_gaps)
    payload = StudyPlanPayload(job_title=job.title, company=job.company, tracks=tracks)
    verified_urls = [res.url for t in tracks for res in t.resources]
    context_text = "\n".join(
        [
            f"Gap: {t.gap} -> "
            + (", ".join(f"{r.title} ({r.url})" for r in t.resources) or (t.uncataloged_notice or ""))
            for t in tracks
        ]
    )

    text = (
        f"I put together a prioritized study plan for {job.title} at {job.company} "
        "using only verified catalog materials."
    )
    model = _resolve_specialist_model(config)
    if model is not None:
        try:
            prompt = (
                "Write 1-2 plain sentences introducing this study plan. "
                "Do NOT invent or output any URLs not listed in Verified Context. "
                "State clearly if any skill gap has no verified material cataloged yet."
            )
            resp = await model.ainvoke(
                [
                    SystemMessage(content=prompt),
                    HumanMessage(
                        content=f"Target: {job.title} at {job.company}\nVerified Context:\n{context_text}"
                    ),
                ],
                config,
            )
            candidate_text = str(resp.content).strip()
            if candidate_text:
                text = candidate_text
        except Exception as exc:
            logger.debug("Study Guide LLM phrasing fallback: %s", exc)

    payload_dict = payload.model_dump(by_alias=True)
    msg = AIMessage(
        content=text,
        additional_kwargs={
            "agent_id": "gaps-guide",
            "routing_note": state.get("routing_note", "Study Guide took over this request"),
            "payload": payload_dict,
        },
    )
    return {
        "messages": [msg],
        "retrieved_context": f"{context_text}\nVerified URLs: {', '.join(verified_urls)}",
        "structured_payload": payload_dict,
    }


class _InterviewEvalLLM(BaseModel):
    met_criteria_names: list[str] = Field(default_factory=list)
    coaching_tip: str = ""


def _evaluate_answer_deterministically(
    question: InterviewQuestion, answer_text: str, profile: CandidateProfile
) -> InterviewEvaluation:
    lower_answer = answer_text.lower()
    met_criteria: list[MetCriterion] = []
    answer_gaps: list[AnswerGap] = []

    for crit in question.criteria:
        matched_kws = [kw for kw in crit.keywords if kw.lower() in lower_answer]
        if matched_kws:
            met_criteria.append(
                MetCriterion(
                    name=crit.name,
                    evidence=f"Covered clearly ({', '.join(matched_kws[:3])}).",
                )
            )
        else:
            answer_gaps.append(AnswerGap(name=crit.name, guidance=crit.description))

    primary_project = next(
        (p for p in profile.projects if p.id in question.related_project_ids),
        profile.projects[0],
    )
    suggestion = (
        f'Strong coverage across all criteria. Keep anchoring your story with your real result from "{primary_project.name}".'
        if not answer_gaps
        else (
            f'To strengthen "{answer_gaps[0].name}", tie in your real work on '
            f'"{primary_project.name}" ({primary_project.role}) and explain how you used '
            f"{', '.join(primary_project.skills[:3])}."
        )
    )

    return InterviewEvaluation(
        question_id=question.id,
        rubric_label=question.rubric_label,
        met_criteria=met_criteria,
        answer_gaps=answer_gaps,
        project_coaching=ProjectCoaching(
            project_name=primary_project.name,
            suggestion=suggestion,
            verified_metrics=primary_project.verified_metrics,
        ),
    )


async def interview_coach_node(state: CareerCoachState, config: RunnableConfig) -> dict[str, Any]:
    """Run mock interview questions and evaluate candidate answers against RAG rubrics."""
    user_id = state.get("user_id", "camila_rocha")
    db = get_career_db()
    store = get_vector_store()
    profile = await db.get_profile(user_id)
    job = await _resolve_target_job(user_id, state.get("selected_job_id"))

    if state.get("is_interview_answer"):
        answer_text = _latest_human_text(state)
        rubrics = store.list_all_rubrics()
        active_id = state.get("active_question_id")
        question = next((q for q in rubrics if q.id == active_id), rubrics[0])
        evaluation = _evaluate_answer_deterministically(question, answer_text, profile)

        model = _resolve_specialist_model(config)
        if model is not None:
            try:
                structured = model.with_structured_output(_InterviewEvalLLM)
                rubric_desc = "\n".join(
                    f"- {c.name}: {c.description}" for c in question.criteria
                )
                proj_desc = "\n".join(
                    f"- {p.name} ({p.role}): {p.verified_metrics}" for p in profile.projects
                )
                llm_eval = await structured.ainvoke(
                    [
                        SystemMessage(
                            content=(
                                "Evaluate the candidate's mock interview answer against the rubric criteria below. "
                                "Ground any coaching tip strictly in the candidate's real saved projects."
                            )
                        ),
                        HumanMessage(
                            content=(
                                f"Question: {question.question}\n"
                                f"Rubric Criteria:\n{rubric_desc}\n\n"
                                f"Candidate Real Projects:\n{proj_desc}\n\n"
                                f"Candidate Answer:\n{answer_text}"
                            )
                        ),
                    ],
                    config,
                )
                parsed = (
                    llm_eval
                    if isinstance(llm_eval, _InterviewEvalLLM)
                    else _InterviewEvalLLM.model_validate(llm_eval)
                )
                if parsed.coaching_tip.strip():
                    evaluation.project_coaching.suggestion = parsed.coaching_tip.strip()
            except Exception as exc:
                logger.debug("Interview evaluation LLM fallback: %s", exc)

        payload = InterviewFeedbackPayload(
            evaluation=evaluation, total_criteria=len(question.criteria)
        )
        payload_dict = payload.model_dump(by_alias=True)
        text = f"Here is how your answer scored against the {question.role_track} criteria:"
        msg = AIMessage(
            content=text,
            additional_kwargs={
                "agent_id": "interview-coach",
                "routing_note": "Graded against role rubric",
                "payload": payload_dict,
            },
        )
        return {
            "messages": [msg],
            "retrieved_context": f"Rubric: {question.rubric_label} | Project: {evaluation.project_coaching.project_name}",
            "structured_payload": payload_dict,
        }

    mode = state.get("interview_mode", "Technical")
    question = store.search_rubrics(role_query=job.title, mode=mode)
    payload_prompt = InterviewPromptPayload(question=question, target_company=job.company)
    payload_dict = payload_prompt.model_dump(by_alias=True)
    text = (
        f"Let's practice for {job.title} at {job.company}. "
        "Reply in the box below and I'll grade your answer against the role criteria."
    )
    msg = AIMessage(
        content=text,
        additional_kwargs={
            "agent_id": "interview-coach",
            "routing_note": state.get("routing_note", "Interview Coach took over this request"),
            "payload": payload_dict,
        },
    )
    return {
        "messages": [msg],
        "active_question_id": question.id,
        "retrieved_context": f"Question {question.id} ({question.rubric_label})",
        "structured_payload": payload_dict,
    }


def _build_deterministic_cover_letter(
    profile: CandidateProfile, job: JobListing, tone: str
) -> CoverLetterDraft:
    def _overlap(proj) -> int:
        job_stack = {s.lower() for s in job.stack}
        return sum(1 for s in proj.skills if s.lower() in job_stack)

    scored = sorted(profile.projects, key=_overlap, reverse=True)
    lead = scored[0]
    second = scored[1] if len(scored) > 1 else scored[0]

    profile_skills = {s.lower() for s in profile.skills}
    matched_stack = [tech for tech in job.stack if tech.lower() in profile_skills]
    stack_summary = ", ".join(matched_stack[:4]) if matched_stack else "Python and FastAPI"

    if tone == "Direct":
        paragraphs = [
            f"Hello {job.company} Hiring Team,",
            (
                f"I am applying for the {job.title} role. Over the past 5 years I have built production "
                f"Python APIs and search pipelines with {stack_summary}, matching the core engineering needs outlined in your description."
            ),
            (
                f"Most recently, in my {lead.name} ({lead.role}), I built a production system using "
                f"{', '.join(lead.skills[:4])}. {lead.verified_metrics}"
            ),
            (
                f"Earlier, on the {second.name}, I focused on high-throughput reliability: {second.verified_metrics} "
                f"Where your role mentions newer tools ({', '.join(job.missing_gaps[:2]) or 'team workflows'}), "
                "I am studying them directly rather than overstating prior production use."
            ),
            f"I would welcome the chance to walk through my code and engineering trade-offs with the {job.company} team.\nBest regards,\n{profile.name}",
        ]
    else:
        paragraphs = [
            f"Hello {job.company} Team,",
            (
                f"I would love to be considered for the {job.title} position. My background combines 5 years "
                f"of Python backend delivery with applied search engineering ({stack_summary})."
            ),
            (
                f"At Veloce Commerce, I led the {lead.name} — {lead.verified_metrics} "
                f"Alongside that, my {second.name} work delivered consistent production reliability ({second.verified_metrics})."
            ),
            f"Thank you for your time.\nBest regards,\n{profile.name}",
        ]

    evidence_links = [
        EvidenceLink(
            claim=f"{lead.name}: {lead.verified_metrics}",
            resume_source=lead.resume_excerpt,
        ),
        EvidenceLink(
            claim=f"{second.name}: {second.verified_metrics}",
            resume_source=second.resume_excerpt,
        ),
    ]

    masked_audit = mask_pii(profile.raw_resume_text)
    masked_preview = "\n".join(masked_audit.masked_text.splitlines()[:5])
    return CoverLetterDraft(
        job_title=job.title,
        company=job.company,
        tone="Direct" if tone == "Direct" else "Concise",
        paragraphs=paragraphs,
        evidence_links=evidence_links,
        pii_audit_summary=(
            f"{len(masked_audit.findings)} personal details (CPF, phone, email, address) "
            "were automatically masked before saving."
        ),
        masked_log_preview=masked_preview,
    )


class _CoverLetterLLM(BaseModel):
    paragraphs: list[str] = Field(min_length=2, max_length=6)


async def cover_letter_node(state: CareerCoachState, config: RunnableConfig) -> dict[str, Any]:
    """Draft a grounded cover letter strictly from verified candidate projects and masked resume."""
    user_id = state.get("user_id", "camila_rocha")
    tone = state.get("cover_letter_tone", "Direct")
    db = get_career_db()
    profile = await db.get_profile(user_id)
    job = await _resolve_target_job(user_id, state.get("selected_job_id"))

    draft = _build_deterministic_cover_letter(profile, job, tone)
    masked_resume = mask_pii(profile.raw_resume_text).masked_text

    model = _resolve_specialist_model(config)
    if model is not None:
        try:
            structured = model.with_structured_output(_CoverLetterLLM)
            proj_facts = "\n".join(
                f"- {p.name} ({p.role}): {p.verified_metrics}" for p in profile.projects
            )
            llm_draft = await structured.ainvoke(
                [
                    SystemMessage(
                        content=(
                            f"Write a {tone.lower()} cover letter in 3 to 5 short paragraphs. "
                            "Use ONLY verified facts and metrics from the candidate's projects below. "
                            "Never invent roles, employers, or skills listed in missing_gaps."
                        )
                    ),
                    HumanMessage(
                        content=(
                            f"Target Job: {job.title} at {job.company}\n"
                            f"{wrap_untrusted_text('job_description', job.description[:1200])}\n\n"
                            f"Candidate Verified Projects:\n{proj_facts}\n\n"
                            f"Masked Resume:\n{masked_resume[:1800]}"
                        )
                    ),
                ],
                config,
            )
            parsed = (
                llm_draft
                if isinstance(llm_draft, _CoverLetterLLM)
                else _CoverLetterLLM.model_validate(llm_draft)
            )
            # Ensure no raw PII leaked into generated paragraphs
            cleaned_paras = [mask_pii(p).masked_text for p in parsed.paragraphs if p.strip()]
            if len(cleaned_paras) >= 2:
                draft.paragraphs = cleaned_paras
        except Exception as exc:
            logger.debug("Cover Letter LLM fallback: %s", exc)

    payload = CoverLetterPayload(draft=draft)
    payload_dict = payload.model_dump(by_alias=True)
    text = (
        f"Here is an editable cover letter draft for {job.company} grounded strictly "
        "in your verified projects. Feel free to edit directly below."
    )
    msg = AIMessage(
        content=text,
        additional_kwargs={
            "agent_id": "cover-letter",
            "routing_note": state.get(
                "routing_note", "Cover Letter Writer took over this request"
            ),
            "payload": payload_dict,
        },
    )
    return {
        "messages": [msg],
        "retrieved_context": "\n".join(e.resume_source for e in draft.evidence_links),
        "structured_payload": payload_dict,
    }
