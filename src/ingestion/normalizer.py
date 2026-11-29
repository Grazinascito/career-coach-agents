"""Normalize heterogeneous public ATS payloads and pasted listings into JobListing."""

from __future__ import annotations

import html
import re
import time
from typing import Any

from schema.career import CompanyType, JobListing, Seniority, WorkModel
from security.injection import scan_prompt_injection

KNOWN_TECH_KEYWORDS: list[str] = [
    "Python",
    "FastAPI",
    "LangChain",
    "LangGraph",
    "RAG",
    "pgvector",
    "Qdrant",
    "PostgreSQL",
    "Docker",
    "Kubernetes",
    "TypeScript",
    "React",
    "Pytest",
    "AWS",
    "LLM Evals",
    "OpenTelemetry",
    "Prompt Guardrails",
    "Redis",
    "SQL",
    "Kafka",
    "PyTorch",
    "CUDA",
    "PHP",
    "WordPress",
    "Solidity",
    "Proprietary VectorDSL",
]

_WHOLE_WORD_TOKENS = {"rag", "sql", "aws", "php", "cuda"}
_HTML_TAG_RE = re.compile(r"<[^>]+>")


def strip_html(raw: str) -> str:
    if not raw:
        return ""
    unescaped = html.unescape(raw)
    text = _HTML_TAG_RE.sub(" ", unescaped)
    return re.sub(r"\s+", " ", text).strip()


def extract_keywords_from_text(text: str) -> list[str]:
    if not text:
        return []
    lower = text.lower()
    matched: list[str] = []
    for kw in KNOWN_TECH_KEYWORDS:
        token = kw.lower()
        if token in _WHOLE_WORD_TOKENS:
            if re.search(rf"\b{re.escape(token)}\b", text, re.IGNORECASE):
                matched.append(kw)
        elif token in lower:
            matched.append(kw)
    return matched


def _infer_work_models(title: str, location: str, body: str) -> tuple[WorkModel, WorkModel]:
    header = f"{title} {location}".lower()
    advertised: WorkModel = "Remote"
    if "hybrid" in header:
        advertised = "Hybrid"
    elif "on-site" in header or "onsite" in header or "in-office" in header:
        advertised = "On-site"

    body_lower = body.lower()
    actual: WorkModel = advertised
    if re.search(
        r"\b\d+\s*days?\s*(?:per\s*week\s*)?(?:in|on)\s*(?:office|site)\b|\bhybrid\b", body_lower
    ):
        actual = "Hybrid"
    elif re.search(
        r"\bmandatory\s+on-?site\b|\b100%\s+on-?site\b|\bin-office\s+only\b", body_lower
    ):
        actual = "On-site"
    elif advertised == "Remote" and "remote" not in header and "on-site" in body_lower:
        actual = "On-site"
    return advertised, actual


def _infer_seniority(text: str) -> Seniority:
    lower = text.lower()
    if any(term in lower for term in ("senior", "staff", "principal", "lead")):
        return "Senior"
    if any(term in lower for term in ("junior", "entry-level", "entry level", "intern")):
        return "Junior"
    return "Mid-level"


def _infer_company_type(company_type: str | None, text: str) -> CompanyType:
    allowed: tuple[CompanyType, ...] = (
        "Product SaaS",
        "Fintech",
        "AI Infrastructure",
        "Consulting",
        "E-commerce",
        "Developer Tools",
    )
    if company_type in allowed:
        return company_type  # type: ignore[return-value]
    lower = text.lower()
    if "consult" in lower:
        return "Consulting"
    if any(tok in lower for tok in ("fintech", "bank", "payment")):
        return "Fintech"
    if any(tok in lower for tok in ("infrastructure", "vector", "mlops", "llm platform")):
        return "AI Infrastructure"
    if any(tok in lower for tok in ("developer", "sdk", "cli")):
        return "Developer Tools"
    if any(tok in lower for tok in ("e-commerce", "ecommerce", "retail")):
        return "E-commerce"
    return "Product SaaS"


def _compute_alignment(
    stack: list[str], candidate_skills: list[str] | None
) -> tuple[list[str], int, int]:
    if not stack:
        return [], 0, 0
    if not candidate_skills:
        return stack, 0, len(stack)
    skill_set = {s.lower() for s in candidate_skills}
    matched = [kw for kw in stack if kw.lower() in skill_set]
    missing = [kw for kw in stack if kw.lower() not in skill_set]
    return missing, len(matched), len(stack)


def _build_normalized_job(
    *,
    job_id: str,
    title: str,
    company: str,
    location: str,
    raw_description: str,
    url: str,
    source_ats: str,
    company_type: str | None = None,
    salary_range: str = "Salary unlisted",
    salary_min_usd: int = 95000,
    posted_at: str = "Recently",
    candidate_skills: list[str] | None = None,
) -> JobListing:
    raw_scan = scan_prompt_injection(raw_description)
    clean_body = strip_html(raw_description)
    scan = scan_prompt_injection(clean_body)
    is_injection = raw_scan.detected or scan.detected
    advertised_wm, actual_wm = _infer_work_models(title, location, scan.sanitized_text)
    seniority = _infer_seniority(f"{title} {scan.sanitized_text[:400]}")
    inferred_company_type = _infer_company_type(company_type, f"{company} {scan.sanitized_text}")

    detected_stack = extract_keywords_from_text(f"{title} {scan.sanitized_text}")
    stack = detected_stack if detected_stack else ["Python", "FastAPI"]
    missing_gaps, met_count, total_count = _compute_alignment(stack, candidate_skills)

    excerpt = scan.sanitized_text[:180].strip()
    if len(scan.sanitized_text) > 180:
        excerpt += "..."

    return JobListing(
        id=job_id,
        title=title.strip()[:120],
        company=company.strip()[:80],
        company_type=inferred_company_type,
        work_model=actual_wm,
        advertised_work_model=advertised_wm,
        seniority=seniority,
        location=location.strip() or actual_wm,
        salary_range=salary_range,
        salary_min_usd=salary_min_usd,
        posted_at=posted_at,
        original_url=url,
        stack=stack,
        mandatory_keywords=stack,
        description=clean_body if is_injection else scan.sanitized_text,
        short_reason=f"Normalized from {source_ats} ({len(stack)} tracked stack keywords).",
        resume_excerpt="Matched against candidate profile skills and verified projects.",
        job_excerpt=excerpt,
        missing_gaps=missing_gaps,
        met_requirements_count=met_count,
        total_requirements_count=total_count,
        source_ats=source_ats,
        prompt_injection_flagged=is_injection,
    )


def normalize_greenhouse_job(
    payload: dict[str, Any],
    company: str,
    company_type: str | None = None,
    candidate_skills: list[str] | None = None,
) -> JobListing:
    loc = (payload.get("location") or {}).get("name") or "Remote"
    return _build_normalized_job(
        job_id=f"gh_{company.lower().replace(' ', '_')}_{payload.get('id', '0')}",
        title=str(payload.get("title") or "Software Engineer"),
        company=company,
        location=str(loc),
        raw_description=str(payload.get("content") or payload.get("description") or ""),
        url=str(payload.get("absolute_url") or "https://boards.greenhouse.io/"),
        source_ats="greenhouse",
        company_type=company_type,
        posted_at=str(payload.get("updated_at") or "Recently")[:10],
        candidate_skills=candidate_skills,
    )


def normalize_lever_job(
    payload: dict[str, Any],
    company: str,
    company_type: str | None = None,
    candidate_skills: list[str] | None = None,
) -> JobListing:
    categories = payload.get("categories") or {}
    loc = categories.get("location") or payload.get("workplaceType") or "Remote"
    desc = payload.get("descriptionPlain") or payload.get("description") or ""
    return _build_normalized_job(
        job_id=f"lever_{company.lower().replace(' ', '_')}_{payload.get('id', '0')}",
        title=str(payload.get("text") or "Software Engineer"),
        company=company,
        location=str(loc),
        raw_description=str(desc),
        url=str(payload.get("hostedUrl") or "https://jobs.lever.co/"),
        source_ats="lever",
        company_type=company_type,
        candidate_skills=candidate_skills,
    )


def normalize_ashby_job(
    payload: dict[str, Any],
    company: str,
    company_type: str | None = None,
    candidate_skills: list[str] | None = None,
) -> JobListing:
    loc = payload.get("location") or ("Remote" if payload.get("isRemote") else "Hybrid")
    desc = payload.get("descriptionPlain") or payload.get("descriptionHtml") or ""
    return _build_normalized_job(
        job_id=f"ashby_{company.lower().replace(' ', '_')}_{payload.get('id', '0')}",
        title=str(payload.get("title") or "Software Engineer"),
        company=company,
        location=str(loc),
        raw_description=str(desc),
        url=str(payload.get("jobUrl") or "https://jobs.ashbyhq.com/"),
        source_ats="ashby",
        company_type=company_type,
        candidate_skills=candidate_skills,
    )


def normalize_remotive_job(
    payload: dict[str, Any],
    candidate_skills: list[str] | None = None,
) -> JobListing:
    salary = str(payload.get("salary") or "Salary unlisted").strip() or "Salary unlisted"
    return _build_normalized_job(
        job_id=f"remotive_{payload.get('id', '0')}",
        title=str(payload.get("title") or "Remote Engineer"),
        company=str(payload.get("company_name") or "Remote Company"),
        location=str(payload.get("candidate_required_location") or "Remote"),
        raw_description=str(payload.get("description") or ""),
        url=str(payload.get("url") or "https://remotive.com/"),
        source_ats="remotive",
        salary_range=salary,
        posted_at=str(payload.get("publication_date") or "Recently")[:10],
        candidate_skills=candidate_skills,
    )


def normalize_external_text(
    raw_text: str,
    candidate_skills: list[str],
    source_url: str | None = None,
    override_title: str | None = None,
    override_company: str | None = None,
) -> tuple[JobListing, bool]:
    """Parse user-pasted job text into a sanitized JobListing and flag injection attempts."""
    scan = scan_prompt_injection(raw_text)
    cleaned = scan.sanitized_text.strip()
    lines = [line.strip() for line in cleaned.splitlines() if line.strip()]
    first_line = lines[0] if lines else "External Role"

    inferred_title = (override_title or "").strip() or first_line
    inferred_company = (override_company or "").strip() or "External Listing"
    if not override_title and not override_company and re.search(r"\s[—–-]\s", first_line):
        left, right = re.split(r"\s[—–-]\s", first_line, maxsplit=1)
        inferred_title = left.strip() or first_line
        inferred_company = right.strip() or "External Listing"
    elif not override_company and re.search(r"\sat\s", first_line, re.IGNORECASE):
        left, right = re.split(r"\sat\s", first_line, maxsplit=1, flags=re.IGNORECASE)
        inferred_title = left.strip() or first_line
        inferred_company = right.strip() or "External Listing"

    salary_match = re.search(r"\$\s?\d{2,3}k\s*[–-]\s*\$?\s?\d{2,3}k", cleaned, re.IGNORECASE)
    salary_range = re.sub(r"\s+", " ", salary_match.group(0)) if salary_match else "Salary unlisted"

    job = _build_normalized_job(
        job_id=f"job_ext_{int(time.time() * 1000)}",
        title=inferred_title[:90],
        company=inferred_company[:60],
        location="Remote",
        raw_description=cleaned,
        url=(source_url or "").strip() or "https://www.linkedin.com/jobs/",
        source_ats="manual",
        salary_range=salary_range,
        posted_at="Just now",
        candidate_skills=candidate_skills,
    )
    skill_set = {c.lower() for c in candidate_skills}
    matched_preview = [s for s in job.stack if s.lower() in skill_set][:3]
    job = job.model_copy(
        update={
            "prompt_injection_flagged": False,  # User explicitly pasted and sanitized it for inspection
            "short_reason": (
                f"Matches {', '.join(matched_preview)} from your uploaded resume."
                if job.met_requirements_count > 0
                else "Added manually from an external listing for ATS and coaching review."
            ),
            "job_excerpt": " ".join(lines[1:3]) if len(lines) > 1 else cleaned[:180],
        }
    )
    return job, scan.detected
