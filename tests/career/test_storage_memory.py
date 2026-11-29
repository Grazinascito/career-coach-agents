"""Tests for persistent operational memory, user isolation, and 3x weak signal promotion."""

from pathlib import Path

import pytest

from schema.career import JobListing
from storage.career_db import CareerDB, rank_jobs_with_guardrails


def _make_consulting_job(job_id: str, company: str) -> JobListing:
    return JobListing(
        id=job_id,
        title="AI Solutions Consultant",
        company=company,
        company_type="Consulting",
        work_model="Remote",
        advertised_work_model="Remote",
        seniority="Mid-level",
        location="Remote",
        salary_range="$95k – $110k",
        salary_min_usd=95000,
        posted_at="1d ago",
        original_url=f"https://example.com/{job_id}",
        stack=["Python", "FastAPI", "RAG"],
        mandatory_keywords=["Python", "FastAPI", "RAG"],
        description="Remote Python consulting role.",
        met_requirements_count=3,
        total_requirements_count=3,
    )


@pytest.mark.asyncio
async def test_explicit_rejection_creates_user_isolated_rule(tmp_path: Path) -> None:
    db = CareerDB(db_path=tmp_path / "memory.db")
    await db.setup()

    job = _make_consulting_job("job_c1", "ConsultCo")
    res = await db.reject_job_with_reason("user_a", job, "company_type")

    assert res.promoted_rule is not None
    assert res.promoted_rule.attribute_key == "companyType"
    assert res.promoted_rule.attribute_value == "Consulting"
    assert res.promoted_rule.origin == "explicit_reason"

    user_a_rules = await db.list_learned_rules("user_a")
    user_b_rules = await db.list_learned_rules("user_b")
    assert any(r.attribute_value == "Consulting" for r in user_a_rules)
    assert len(user_b_rules) == 0


@pytest.mark.asyncio
async def test_weak_signal_promotes_only_on_third_skip(tmp_path: Path) -> None:
    db = CareerDB(db_path=tmp_path / "weak.db")
    await db.setup()

    jobs = [_make_consulting_job(f"job_w{i}", f"Firm {i}") for i in range(1, 4)]

    first = await db.reject_job_without_reason("user_w", jobs[0])
    assert first.promoted_rule is None
    assert first.weak_signals[0].count == 1

    second = await db.reject_job_without_reason("user_w", jobs[1])
    assert second.promoted_rule is None
    assert second.weak_signals[0].count == 2

    third = await db.reject_job_without_reason("user_w", jobs[2])
    assert third.promoted_rule is not None
    assert third.promoted_rule.origin == "weak_signal_recurrence"
    assert third.weak_signals[0].count == 3


@pytest.mark.asyncio
async def test_ranking_quarantines_injection_and_filters_contradictions(tmp_path: Path) -> None:
    db = CareerDB(db_path=tmp_path / "rank.db")
    await db.setup()

    profile = await db.get_profile("camila_rocha")
    catalog, _ = await db.list_jobs("camila_rocha")
    rules = await db.list_learned_rules("camila_rocha")

    visible, quarantined, filtered_count = rank_jobs_with_guardrails(
        jobs=catalog,
        constraints=profile.constraints,
        learned_rules=rules,
        hidden_job_ids=[],
        user_id="camila_rocha",
    )

    visible_ids = {item.job.id for item in visible}
    quarantined_ids = {item.job.id for item in quarantined}

    assert "job_prompt_injection_attack" in quarantined_ids
    assert "job_prompt_injection_attack" not in visible_ids
    assert "job_contradictory_remote" not in visible_ids
    assert "job_senior_staff_ml" not in visible_ids
    assert filtered_count >= 2
