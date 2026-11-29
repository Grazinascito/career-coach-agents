"""Deterministic + LLM-assisted ATS resume diagnosis with anti-fabrication guardrails."""

from __future__ import annotations

import logging
import re
import time

from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel, Field

from ats.parser import ParsedResume, analyze_resume_structure
from core.llm import get_deterministic_model
from core.settings import settings
from ingestion.normalizer import extract_keywords_from_text
from schema.career import (
    AtsDiagnosisReport,
    AtsSuggestion,
    BlockedFabrication,
    JobListing,
    ParsingAlert,
)
from schema.models import FakeModelName
from security.injection import scan_prompt_injection, wrap_untrusted_text
from security.pii import mask_pii

logger = logging.getLogger(__name__)

_WHOLE_WORD_TERMS = {"rag", "aws", "php", "sql", "cuda"}


class _RewrittenSuggestionsSchema(BaseModel):
    suggestions: list[AtsSuggestion] = Field(default_factory=list)


def _term_present_in_text(text: str, term: str) -> bool:
    token = term.lower()
    if token in _WHOLE_WORD_TERMS:
        return bool(re.search(rf"\b{re.escape(token)}\b", text, re.IGNORECASE))
    return token in text.lower()


def _find_supporting_resume_line(resume_text: str, keyword: str) -> str | None:
    lines = [line.strip() for line in resume_text.splitlines() if len(line.strip()) > 20]
    lower_kw = keyword.lower()
    for line in lines:
        if lower_kw in line.lower():
            return line
    return None


def _build_parsing_alerts(parsed: ParsedResume) -> list[ParsingAlert]:
    ext = parsed.filename.rsplit(".", 1)[-1].upper() if "." in parsed.filename else "FILE"
    found_labels = [
        label
        for flag, label in [
            (parsed.has_summary, "Summary"),
            (parsed.has_experience, "Experience"),
            (parsed.has_skills, "Skills"),
            (parsed.has_education, "Education"),
        ]
        if flag
    ]

    return [
        ParsingAlert(
            severity="pass" if (parsed.is_supported_format and parsed.is_readable) else "warning",
            title=(
                f"Clean file readability ({ext})"
                if (parsed.is_supported_format and parsed.is_readable)
                else "Readability or format issue"
            ),
            detail=(
                "Single-column text extracted cleanly with no broken characters or hidden tables."
                if (parsed.is_supported_format and parsed.is_readable)
                else "Upload a standard, text-selectable PDF or DOCX file for accurate ATS parsing."
            ),
        ),
        ParsingAlert(
            severity="pass" if parsed.sections_found == parsed.sections_total else "warning",
            title=(
                "All 4 standard resume sections found"
                if parsed.sections_found == parsed.sections_total
                else "Missing one or more standard resume sections"
            ),
            detail=f"Sections detected: {', '.join(found_labels) if found_labels else 'None'}.",
        ),
        ParsingAlert(
            severity="pass" if parsed.has_metrics else "warning",
            title=(
                "Quantified project results present"
                if parsed.has_metrics
                else "No quantified outcomes detected yet"
            ),
            detail=(
                "Measurable impact figures are clearly attached to real experience entries."
                if parsed.has_metrics
                else "Add real, verifiable outcomes to your existing project bullets where applicable."
            ),
        ),
    ]


async def _refine_suggestions_with_llm(
    masked_resume: str,
    job_context: str,
    matched_terms: list[str],
    baseline: list[AtsSuggestion],
) -> list[AtsSuggestion]:
    """Optionally polish grounded suggestions via configured LLM, enforcing evidence checks."""
    if (
        not baseline
        or settings.USE_FAKE_MODEL
        or settings.DEFAULT_MODEL in (None, FakeModelName.FAKE)
    ):
        return baseline

    try:
        model_name = settings.SPECIALIST_MODEL or settings.DEFAULT_MODEL
        model = get_deterministic_model(model_name)
        structured = model.with_structured_output(_RewrittenSuggestionsSchema)
        prompt = (
            "You are an honest ATS resume advisor. Rewrite concise phrasing tips ONLY for skills "
            f"already proven in the resume ({', '.join(matched_terms)}). "
            "Never suggest adding skills missing from the resume. "
            "Each suggestion MUST quote `original_resume_evidence` verbatim from the resume."
        )
        user_msg = (
            f"Masked Resume:\n{masked_resume[:3000]}\n\n"
            f"{wrap_untrusted_text('target_job', job_context[:1500])}\n\n"
            f"Baseline items: {[s.model_dump() for s in baseline]}"
        )
        result = await structured.ainvoke(
            [SystemMessage(content=prompt), HumanMessage(content=user_msg)]
        )
        parsed = (
            result
            if isinstance(result, _RewrittenSuggestionsSchema)
            else _RewrittenSuggestionsSchema.model_validate(result)
        )
        # Anti-fabrication post-check: keep only suggestions whose target requirement is matched
        # and whose quoted evidence actually exists in the masked resume.
        matched_lower = {m.lower() for m in matched_terms}
        resume_lower = masked_resume.lower()
        verified: list[AtsSuggestion] = []
        for item in parsed.suggestions:
            if (
                item.target_requirement.lower() in matched_lower
                and item.original_resume_evidence
                and item.original_resume_evidence.strip().lower()[:35] in resume_lower
            ):
                verified.append(item)
        return verified or baseline
    except Exception as exc:
        logger.debug("Using deterministic ATS suggestions fallback: %s", exc)
        return baseline


async def run_ats_diagnosis(
    resume_file_name: str,
    resume_text: str,
    target_job: JobListing | None = None,
    external_job_text: str | None = None,
    parsed_resume: ParsedResume | None = None,
    use_llm: bool = True,
) -> AtsDiagnosisReport:
    """Run deterministic ATS checks, PII masking, injection defense, and anti-fabrication."""
    parsed = parsed_resume or analyze_resume_structure(resume_file_name, resume_text)
    pii_masking = mask_pii(resume_text)

    is_external = target_job is None and bool((external_job_text or "").strip())
    raw_job_text = (
        f"{target_job.title} {target_job.description} {' '.join(target_job.mandatory_keywords)}"
        if target_job is not None
        else (external_job_text or "")
    )
    injection_scan = scan_prompt_injection(raw_job_text)

    if target_job is not None:
        required_terms = list(
            dict.fromkeys([*target_job.mandatory_keywords, *target_job.missing_gaps])
        )
    else:
        required_terms = list(
            dict.fromkeys(extract_keywords_from_text(injection_scan.sanitized_text))
        )
    if not required_terms:
        required_terms = ["Python", "FastAPI", "RAG"]

    matched_terms: list[str] = []
    missing_gaps: list[str] = []
    for term in required_terms:
        if _term_present_in_text(pii_masking.masked_text, term):
            matched_terms.append(term)
        else:
            missing_gaps.append(term)

    parsing_alerts = _build_parsing_alerts(parsed)
    parseability_passed = sum(1 for a in parsing_alerts if a.severity == "pass")

    honest_suggestions: list[AtsSuggestion] = []
    for matched in matched_terms[:3]:
        evidence_line = _find_supporting_resume_line(pii_masking.masked_text, matched)
        if evidence_line:
            honest_suggestions.append(
                AtsSuggestion(
                    id=f"sug_{matched.lower().replace(' ', '_')}",
                    section="Summary & Experience",
                    target_requirement=matched,
                    recommendation=(
                        f'Highlight your proven "{matched}" work near the top summary '
                        "so hiring software reads it first."
                    ),
                    original_resume_evidence=evidence_line,
                )
            )

    if use_llm:
        honest_suggestions = await _refine_suggestions_with_llm(
            masked_resume=pii_masking.masked_text,
            job_context=injection_scan.sanitized_text,
            matched_terms=matched_terms,
            baseline=honest_suggestions,
        )

    blocked_fabrications = [
        BlockedFabrication(
            requirement=gap,
            reason=(
                f'"{gap}" does not appear in {resume_file_name}, '
                "so we will not suggest adding it to your resume."
            ),
            recommended_action=f'Add "{gap}" to your Study Plan to build real proficiency instead.',
        )
        for gap in missing_gaps
    ]

    first_ext_line = next(
        (line.strip() for line in (external_job_text or "").splitlines() if line.strip()),
        "Pasted External Role",
    )

    return AtsDiagnosisReport(
        id=f"ats_{int(time.time() * 1000)}",
        created_at="Just now",
        resume_file_name=resume_file_name,
        target_job_id=target_job.id if target_job else None,
        target_job_title=target_job.title if target_job else first_ext_line[:90],
        target_company=target_job.company if target_job else "External Listing",
        is_external_job=is_external,
        parseability_passed=parseability_passed,
        parseability_total=len(parsing_alerts),
        sections_found=parsed.sections_found,
        sections_total=parsed.sections_total,
        parsing_alerts=parsing_alerts,
        matched_terms=matched_terms,
        missing_gaps=missing_gaps,
        honest_suggestions=honest_suggestions,
        blocked_fabrications=blocked_fabrications,
        pii_masking=pii_masking,
        injection_detected=injection_scan.detected,
        injection_patterns=injection_scan.patterns,
    )
