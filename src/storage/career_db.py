"""Async SQLite repository for profiles, Kanban job state, operational memory, and telemetry."""

from __future__ import annotations

import json
import logging
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path

import aiosqlite

from core.settings import settings
from schema.career import (
    AgentTelemetryStats,
    AtsDiagnosisReport,
    CandidateProfile,
    HardConstraints,
    JobListing,
    LearnedRule,
    PipelineStage,
    RankedJobResult,
    RejectionReasonId,
    RejectJobResponse,
    SecurityReviewItem,
    TelemetrySummary,
    WeakSignalRecord,
)
from security.injection import scan_prompt_injection
from security.pii import sanitize_for_logging

logger = logging.getLogger(__name__)

_CANDIDATE_ROOT = Path(__file__).resolve().parents[2]
_PROJECT_ROOT = _CANDIDATE_ROOT if (_CANDIDATE_ROOT / "data").exists() else Path.cwd()
_DEFAULT_PROFILE_PATH = _PROJECT_ROOT / "data" / "default_profile.json"
_SNAPSHOT_PATH = _PROJECT_ROOT / "data" / "snapshots" / "jobs_snapshot.json"

_db_singleton: CareerDB | None = None


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _does_job_match_rule(job: JobListing, rule: LearnedRule) -> bool:
    if not rule.active:
        return False
    key = rule.attribute_key
    val = rule.attribute_value.lower()
    if key == "companyType":
        return job.company_type.lower() == val
    if key == "stack":
        return any(tech.lower() == val for tech in job.stack)
    if key == "workModel":
        return job.work_model.lower() == val
    if key == "seniority":
        return job.seniority.lower() == val
    if key == "salary":
        try:
            floor = int(float(rule.attribute_value))
            return job.salary_min_usd < floor
        except ValueError:
            return False
    return False


def rank_jobs_with_guardrails(
    jobs: list[JobListing],
    constraints: HardConstraints,
    learned_rules: list[LearnedRule],
    hidden_job_ids: list[str],
    user_id: str,
) -> tuple[list[RankedJobResult], list[SecurityReviewItem], int]:
    """Enforce injection quarantine, hard constraints, and user-isolated rule demotion."""
    user_rules = [r for r in learned_rules if r.user_id == user_id and r.active]
    hidden_set = set(hidden_job_ids)

    visible_jobs: list[RankedJobResult] = []
    quarantined_jobs: list[SecurityReviewItem] = []
    filtered_out_count = 0

    for job in jobs:
        scan = scan_prompt_injection(job.description)
        if job.prompt_injection_flagged or scan.detected:
            quarantined_jobs.append(
                SecurityReviewItem(
                    job=job,
                    detected_patterns=scan.patterns or ["Flagged during ingestion"],
                    sanitized_summary=scan.sanitized_text,
                )
            )
            continue

        if job.id in hidden_set:
            continue

        work_model_pass = (
            constraints.work_model == "Any" or job.work_model == constraints.work_model
        )
        seniority_pass = constraints.seniority == "Any" or job.seniority == constraints.seniority
        salary_pass = job.salary_min_usd >= constraints.min_salary_usd
        job_stack_lower = {s.lower() for s in job.stack}
        stack_pass = not constraints.required_stack or all(
            req.lower() in job_stack_lower for req in constraints.required_stack
        )

        if not (work_model_pass and seniority_pass and salary_pass and stack_pass):
            filtered_out_count += 1
            continue

        matching_rule = next((r for r in user_rules if _does_job_match_rule(job, r)), None)
        visible_jobs.append(
            RankedJobResult(
                job=job,
                met_count=job.met_requirements_count,
                total_count=job.total_requirements_count,
                demoted_by_rule=matching_rule,
                contradiction_detected=job.advertised_work_model != job.work_model,
            )
        )

    visible_jobs.sort(
        key=lambda item: (
            1 if item.demoted_by_rule else 0,
            -(item.met_count / max(1, item.total_count)),
            -item.met_count,
        )
    )
    return visible_jobs, quarantined_jobs, filtered_out_count


class CareerDB:
    """Async SQLite persistence backing profiles, Kanban stages, memory rules, and telemetry."""

    def __init__(self, db_path: str | Path | None = None) -> None:
        raw_path = Path(db_path or settings.CAREER_DB_PATH)
        if not raw_path.is_absolute():
            raw_path = _PROJECT_ROOT / raw_path
        self.db_path = raw_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._initialized = False

    @asynccontextmanager
    async def _connect(self) -> AsyncIterator[aiosqlite.Connection]:
        async with aiosqlite.connect(self.db_path) as conn:
            conn.row_factory = aiosqlite.Row
            await conn.execute("PRAGMA journal_mode=WAL")
            yield conn

    async def setup(self) -> None:
        if self._initialized:
            return
        async with self._connect() as conn:
            await conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS candidate_profiles (
                    user_id TEXT PRIMARY KEY,
                    profile_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS jobs (
                    job_id TEXT PRIMARY KEY,
                    user_id TEXT,
                    is_external INTEGER NOT NULL DEFAULT 0,
                    job_json TEXT NOT NULL,
                    prompt_injection_flagged INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS job_stages (
                    user_id TEXT NOT NULL,
                    job_id TEXT NOT NULL,
                    stage TEXT NOT NULL DEFAULT 'recommended',
                    in_progress_label TEXT,
                    hidden INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, job_id)
                );
                CREATE TABLE IF NOT EXISTS learned_rules (
                    rule_id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    rule_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS weak_signals (
                    signal_id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    attribute_key TEXT NOT NULL,
                    attribute_value TEXT NOT NULL,
                    count INTEGER NOT NULL,
                    threshold INTEGER NOT NULL DEFAULT 3,
                    job_ids_json TEXT NOT NULL,
                    last_updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS ats_diagnoses (
                    diagnosis_id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    report_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS telemetry_runs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    run_id TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    agent_name TEXT NOT NULL,
                    model_name TEXT NOT NULL,
                    input_tokens INTEGER NOT NULL DEFAULT 0,
                    output_tokens INTEGER NOT NULL DEFAULT 0,
                    latency_ms REAL NOT NULL DEFAULT 0.0,
                    estimated_cost_usd REAL NOT NULL DEFAULT 0.0,
                    created_at TEXT NOT NULL
                );
                """
            )
            await conn.commit()
        await self._seed_if_empty()
        self._initialized = True

    async def _seed_if_empty(self) -> None:
        async with self._connect() as conn:
            cursor = await conn.execute("SELECT COUNT(*) FROM candidate_profiles")
            row = await cursor.fetchone()
            has_profiles = bool(row and row[0] > 0)

            if not has_profiles and _DEFAULT_PROFILE_PATH.exists():
                profile_data = json.loads(_DEFAULT_PROFILE_PATH.read_text(encoding="utf-8"))
                profile = CandidateProfile.model_validate(profile_data)
                await conn.execute(
                    "INSERT INTO candidate_profiles (user_id, profile_json, updated_at) VALUES (?, ?, ?)",
                    (profile.user_id, profile.model_dump_json(by_alias=True), _now_iso()),
                )

                seed_rule = LearnedRule(
                    id="rule_seed_legacy_php",
                    user_id=profile.user_id,
                    reason_id="stack_mismatch",
                    label="Avoid roles focused on PHP / WordPress",
                    attribute_key="stack",
                    attribute_value="PHP",
                    source_job_title="Full-Stack WordPress Maintainer",
                    source_company="LegacyWeb Studio",
                    created_at="2 days ago",
                    origin="explicit_reason",
                    active=True,
                )
                await conn.execute(
                    "INSERT OR IGNORE INTO learned_rules (rule_id, user_id, rule_json, created_at) VALUES (?, ?, ?, ?)",
                    (
                        seed_rule.id,
                        profile.user_id,
                        seed_rule.model_dump_json(by_alias=True),
                        _now_iso(),
                    ),
                )

                initial_stages = [
                    ("job_linear_ai", "saved", None),
                    ("job_qdrant_cloud", "applied", None),
                    ("job_brex_ai", "in_progress", "Technical round"),
                ]
                for job_id, stage, label in initial_stages:
                    await conn.execute(
                        """
                        INSERT OR IGNORE INTO job_stages (user_id, job_id, stage, in_progress_label, hidden, updated_at)
                        VALUES (?, ?, ?, ?, 0, ?)
                        """,
                        (profile.user_id, job_id, stage, label, _now_iso()),
                    )

            cursor = await conn.execute("SELECT COUNT(*) FROM jobs")
            jobs_row = await cursor.fetchone()
            has_jobs = bool(jobs_row and jobs_row[0] > 0)
            if not has_jobs and _SNAPSHOT_PATH.exists():
                raw_jobs = json.loads(_SNAPSHOT_PATH.read_text(encoding="utf-8"))
                for item in raw_jobs:
                    job = JobListing.model_validate(item)
                    await conn.execute(
                        """
                        INSERT OR IGNORE INTO jobs (job_id, user_id, is_external, job_json, prompt_injection_flagged, created_at)
                        VALUES (?, NULL, 0, ?, ?, ?)
                        """,
                        (
                            job.id,
                            job.model_dump_json(by_alias=True),
                            1 if job.prompt_injection_flagged else 0,
                            _now_iso(),
                        ),
                    )
            await conn.commit()

    async def upsert_catalog_jobs(self, jobs: list[JobListing]) -> int:
        await self.setup()
        async with self._connect() as conn:
            for job in jobs:
                await conn.execute(
                    """
                    INSERT INTO jobs (job_id, user_id, is_external, job_json, prompt_injection_flagged, created_at)
                    VALUES (?, NULL, 0, ?, ?, ?)
                    ON CONFLICT(job_id) DO UPDATE SET
                        job_json = excluded.job_json,
                        prompt_injection_flagged = excluded.prompt_injection_flagged
                    """,
                    (
                        job.id,
                        job.model_dump_json(by_alias=True),
                        1 if job.prompt_injection_flagged else 0,
                        _now_iso(),
                    ),
                )
            await conn.commit()
        return len(jobs)

    async def get_profile(self, user_id: str) -> CandidateProfile:
        await self.setup()
        async with self._connect() as conn:
            cursor = await conn.execute(
                "SELECT profile_json FROM candidate_profiles WHERE user_id = ?", (user_id,)
            )
            row = await cursor.fetchone()
            if row:
                return CandidateProfile.model_validate_json(row["profile_json"])

            if _DEFAULT_PROFILE_PATH.exists():
                base = CandidateProfile.model_validate(
                    json.loads(_DEFAULT_PROFILE_PATH.read_text(encoding="utf-8"))
                )
                profile = base.model_copy(update={"user_id": user_id})
            else:
                profile = CandidateProfile(
                    user_id=user_id,
                    name=user_id,
                    headline="AI & Backend Engineer",
                    location="Remote",
                    current_resume_file_name="resume.pdf",
                    raw_resume_text="",
                    skills=["Python"],
                    projects=[],
                    constraints=HardConstraints(),
                )
            await conn.execute(
                "INSERT INTO candidate_profiles (user_id, profile_json, updated_at) VALUES (?, ?, ?)",
                (user_id, profile.model_dump_json(by_alias=True), _now_iso()),
            )
            await conn.commit()
            return profile

    async def save_profile(self, profile: CandidateProfile) -> CandidateProfile:
        await self.setup()
        async with self._connect() as conn:
            await conn.execute(
                """
                INSERT INTO candidate_profiles (user_id, profile_json, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    profile_json = excluded.profile_json,
                    updated_at = excluded.updated_at
                """,
                (profile.user_id, profile.model_dump_json(by_alias=True), _now_iso()),
            )
            await conn.commit()
        return profile

    async def update_constraints(
        self, user_id: str, constraints: HardConstraints
    ) -> CandidateProfile:
        profile = await self.get_profile(user_id)
        updated = profile.model_copy(update={"constraints": constraints})
        return await self.save_profile(updated)

    async def list_jobs(self, user_id: str) -> tuple[list[JobListing], list[JobListing]]:
        """Return (catalog_jobs, external_user_jobs) for the user."""
        await self.setup()
        catalog_jobs: list[JobListing] = []
        external_jobs: list[JobListing] = []
        async with self._connect() as conn:
            cursor = await conn.execute(
                """
                SELECT is_external, job_json FROM jobs
                WHERE user_id IS NULL OR user_id = ?
                ORDER BY created_at DESC
                """,
                (user_id,),
            )
            for row in await cursor.fetchall():
                job = JobListing.model_validate_json(row["job_json"])
                if row["is_external"]:
                    external_jobs.append(job)
                else:
                    catalog_jobs.append(job)
        return catalog_jobs, external_jobs

    async def get_job(self, job_id: str) -> JobListing | None:
        await self.setup()
        async with self._connect() as conn:
            cursor = await conn.execute("SELECT job_json FROM jobs WHERE job_id = ?", (job_id,))
            row = await cursor.fetchone()
            return JobListing.model_validate_json(row["job_json"]) if row else None

    async def add_external_job(
        self, user_id: str, job: JobListing, stage: PipelineStage
    ) -> JobListing:
        await self.setup()
        async with self._connect() as conn:
            await conn.execute(
                """
                INSERT INTO jobs (job_id, user_id, is_external, job_json, prompt_injection_flagged, created_at)
                VALUES (?, ?, 1, ?, ?, ?)
                """,
                (
                    job.id,
                    user_id,
                    job.model_dump_json(by_alias=True),
                    1 if job.prompt_injection_flagged else 0,
                    _now_iso(),
                ),
            )
            label = "Recruiter screen" if stage == "in_progress" else None
            await conn.execute(
                """
                INSERT INTO job_stages (user_id, job_id, stage, in_progress_label, hidden, updated_at)
                VALUES (?, ?, ?, ?, 0, ?)
                """,
                (user_id, job.id, stage, label, _now_iso()),
            )
            await conn.commit()
        return job

    async def get_job_stages(
        self, user_id: str
    ) -> tuple[dict[str, PipelineStage], dict[str, str], list[str]]:
        await self.setup()
        stages: dict[str, PipelineStage] = {}
        labels: dict[str, str] = {}
        hidden_ids: list[str] = []
        async with self._connect() as conn:
            cursor = await conn.execute(
                "SELECT job_id, stage, in_progress_label, hidden FROM job_stages WHERE user_id = ?",
                (user_id,),
            )
            for row in await cursor.fetchall():
                if row["hidden"]:
                    hidden_ids.append(row["job_id"])
                stages[row["job_id"]] = row["stage"]
                if row["in_progress_label"]:
                    labels[row["job_id"]] = row["in_progress_label"]
        return stages, labels, hidden_ids

    async def set_job_stage(
        self,
        user_id: str,
        job_id: str,
        stage: PipelineStage,
        in_progress_label: str | None = None,
    ) -> None:
        await self.setup()
        async with self._connect() as conn:
            effective_label = in_progress_label
            if stage == "in_progress" and not effective_label:
                cursor = await conn.execute(
                    "SELECT in_progress_label FROM job_stages WHERE user_id = ? AND job_id = ?",
                    (user_id, job_id),
                )
                row = await cursor.fetchone()
                effective_label = (row["in_progress_label"] if row else None) or "Recruiter screen"
            await conn.execute(
                """
                INSERT INTO job_stages (user_id, job_id, stage, in_progress_label, hidden, updated_at)
                VALUES (?, ?, ?, ?, 0, ?)
                ON CONFLICT(user_id, job_id) DO UPDATE SET
                    stage = excluded.stage,
                    in_progress_label = COALESCE(excluded.in_progress_label, job_stages.in_progress_label),
                    hidden = 0,
                    updated_at = excluded.updated_at
                """,
                (user_id, job_id, stage, effective_label, _now_iso()),
            )
            await conn.commit()

    async def hide_job(self, user_id: str, job_id: str) -> None:
        await self.setup()
        async with self._connect() as conn:
            await conn.execute(
                """
                INSERT INTO job_stages (user_id, job_id, stage, in_progress_label, hidden, updated_at)
                VALUES (?, ?, 'recommended', NULL, 1, ?)
                ON CONFLICT(user_id, job_id) DO UPDATE SET
                    hidden = 1,
                    updated_at = excluded.updated_at
                """,
                (user_id, job_id, _now_iso()),
            )
            await conn.commit()

    async def restore_hidden_jobs(self, user_id: str) -> None:
        await self.setup()
        async with self._connect() as conn:
            await conn.execute(
                "UPDATE job_stages SET hidden = 0, updated_at = ? WHERE user_id = ?",
                (_now_iso(), user_id),
            )
            await conn.commit()

    async def list_learned_rules(self, user_id: str) -> list[LearnedRule]:
        await self.setup()
        async with self._connect() as conn:
            cursor = await conn.execute(
                "SELECT rule_json FROM learned_rules WHERE user_id = ? ORDER BY created_at DESC",
                (user_id,),
            )
            return [
                LearnedRule.model_validate_json(r["rule_json"]) for r in await cursor.fetchall()
            ]

    async def delete_learned_rule(self, user_id: str, rule_id: str) -> bool:
        await self.setup()
        async with self._connect() as conn:
            cursor = await conn.execute(
                "DELETE FROM learned_rules WHERE user_id = ? AND rule_id = ?",
                (user_id, rule_id),
            )
            await conn.commit()
            return cursor.rowcount > 0

    async def list_weak_signals(self, user_id: str) -> list[WeakSignalRecord]:
        await self.setup()
        async with self._connect() as conn:
            cursor = await conn.execute(
                "SELECT * FROM weak_signals WHERE user_id = ? ORDER BY last_updated_at DESC",
                (user_id,),
            )
            records = []
            for row in await cursor.fetchall():
                records.append(
                    WeakSignalRecord(
                        id=row["signal_id"],
                        attribute_key="companyType",
                        attribute_value=row["attribute_value"],
                        count=row["count"],
                        threshold=row["threshold"],
                        job_ids=json.loads(row["job_ids_json"]),
                        last_updated_at=row["last_updated_at"],
                    )
                )
            return records

    async def reject_job_with_reason(
        self, user_id: str, job: JobListing, reason_id: RejectionReasonId
    ) -> RejectJobResponse:
        await self.hide_job(user_id, job.id)
        ts_ms = int(time.time() * 1000)
        created_label = "Just now"

        if reason_id == "company_type":
            new_rule = LearnedRule(
                id=f"rule_{ts_ms}_{job.company_type.lower().replace(' ', '_')}",
                user_id=user_id,
                reason_id=reason_id,
                label=f"Avoid {job.company_type.lower()} firms",
                attribute_key="companyType",
                attribute_value=job.company_type,
                source_job_title=job.title,
                source_company=job.company,
                created_at=created_label,
                origin="explicit_reason",
                active=True,
            )
        elif reason_id == "stack_mismatch":
            target_tech = (
                job.missing_gaps[0]
                if job.missing_gaps
                else (job.stack[-1] if job.stack else "Unmatched stack")
            )
            new_rule = LearnedRule(
                id=f"rule_{ts_ms}_stack_{target_tech.lower().replace(' ', '_')}",
                user_id=user_id,
                reason_id=reason_id,
                label=f"Avoid roles requiring {target_tech}",
                attribute_key="stack",
                attribute_value=target_tech,
                source_job_title=job.title,
                source_company=job.company,
                created_at=created_label,
                origin="explicit_reason",
                active=True,
            )
        elif reason_id == "work_model_contradiction":
            new_rule = LearnedRule(
                id=f"rule_{ts_ms}_workmodel",
                user_id=user_id,
                reason_id=reason_id,
                label=f"Avoid {job.work_model.lower()} listings with unclear office policies",
                attribute_key="workModel",
                attribute_value=job.work_model,
                source_job_title=job.title,
                source_company=job.company,
                created_at=created_label,
                origin="explicit_reason",
                active=True,
            )
        elif reason_id == "seniority_mismatch":
            new_rule = LearnedRule(
                id=f"rule_{ts_ms}_seniority",
                user_id=user_id,
                reason_id=reason_id,
                label=f"Avoid {job.seniority.lower()} level roles",
                attribute_key="seniority",
                attribute_value=job.seniority,
                source_job_title=job.title,
                source_company=job.company,
                created_at=created_label,
                origin="explicit_reason",
                active=True,
            )
        else:
            new_floor = job.salary_min_usd + 10000
            new_rule = LearnedRule(
                id=f"rule_{ts_ms}_salary",
                user_id=user_id,
                reason_id=reason_id,
                label=f"Avoid roles paying under ${round(new_floor / 1000)}k",
                attribute_key="salary",
                attribute_value=str(new_floor),
                source_job_title=job.title,
                source_company=job.company,
                created_at=created_label,
                origin="explicit_reason",
                active=True,
            )

        existing_rules = await self.list_learned_rules(user_id)
        duplicate = any(
            r.attribute_key == new_rule.attribute_key
            and r.attribute_value.lower() == new_rule.attribute_value.lower()
            for r in existing_rules
        )
        if not duplicate:
            async with self._connect() as conn:
                await conn.execute(
                    "INSERT INTO learned_rules (rule_id, user_id, rule_json, created_at) VALUES (?, ?, ?, ?)",
                    (new_rule.id, user_id, new_rule.model_dump_json(by_alias=True), _now_iso()),
                )
                await conn.commit()

        rules = await self.list_learned_rules(user_id)
        weak_signals = await self.list_weak_signals(user_id)
        _, _, hidden_ids = await self.get_job_stages(user_id)
        return RejectJobResponse(
            learned_rules=rules,
            weak_signals=weak_signals,
            hidden_job_ids=hidden_ids,
            promoted_rule=None if duplicate else new_rule,
            notice=f'Saved preference "{new_rule.label}" and updated your job rankings.',
        )

    async def reject_job_without_reason(self, user_id: str, job: JobListing) -> RejectJobResponse:
        await self.hide_job(user_id, job.id)
        threshold = 3
        attr_value = job.company_type
        signal_id = f"ws_{user_id}_{attr_value.lower().replace(' ', '_')}"

        async with self._connect() as conn:
            cursor = await conn.execute(
                "SELECT * FROM weak_signals WHERE signal_id = ?", (signal_id,)
            )
            row = await cursor.fetchone()
            if row:
                job_ids = json.loads(row["job_ids_json"])
                if job.id not in job_ids:
                    job_ids.append(job.id)
                count = len(job_ids)
                await conn.execute(
                    "UPDATE weak_signals SET count = ?, job_ids_json = ?, last_updated_at = ? WHERE signal_id = ?",
                    (count, json.dumps(job_ids), "Just now", signal_id),
                )
            else:
                job_ids = [job.id]
                count = 1
                await conn.execute(
                    """
                    INSERT INTO weak_signals
                        (signal_id, user_id, attribute_key, attribute_value, count, threshold, job_ids_json, last_updated_at)
                    VALUES (?, ?, 'companyType', ?, 1, ?, ?, ?)
                    """,
                    (signal_id, user_id, attr_value, threshold, json.dumps(job_ids), "Just now"),
                )
            await conn.commit()

        existing_rules = await self.list_learned_rules(user_id)
        already_has_rule = any(
            r.attribute_key == "companyType" and r.attribute_value.lower() == attr_value.lower()
            for r in existing_rules
        )

        promoted_rule: LearnedRule | None = None
        if count >= threshold and not already_has_rule:
            promoted_rule = LearnedRule(
                id=f"rule_recurrence_{int(time.time() * 1000)}_{attr_value.lower().replace(' ', '_')}",
                user_id=user_id,
                reason_id="company_type",
                label=f"Avoid {attr_value.lower()} firms (after 3 skipped roles)",
                attribute_key="companyType",
                attribute_value=attr_value,
                source_job_title=job.title,
                source_company=job.company,
                created_at="Just now",
                origin="weak_signal_recurrence",
                active=True,
            )
            async with self._connect() as conn:
                await conn.execute(
                    "INSERT INTO learned_rules (rule_id, user_id, rule_json, created_at) VALUES (?, ?, ?, ?)",
                    (
                        promoted_rule.id,
                        user_id,
                        promoted_rule.model_dump_json(by_alias=True),
                        _now_iso(),
                    ),
                )
                await conn.commit()
            notice = (
                f"After 3 skipped {attr_value.lower()} roles, we added "
                f'"{promoted_rule.label}" to Preferences & Memory.'
            )
        else:
            notice = f"Hidden {job.company}. No preference rule was created from this single skip."

        rules = await self.list_learned_rules(user_id)
        weak_signals = await self.list_weak_signals(user_id)
        _, _, hidden_ids = await self.get_job_stages(user_id)
        return RejectJobResponse(
            learned_rules=rules,
            weak_signals=weak_signals,
            hidden_job_ids=hidden_ids,
            promoted_rule=promoted_rule,
            notice=notice,
        )

    async def save_ats_diagnosis(
        self, user_id: str, report: AtsDiagnosisReport
    ) -> AtsDiagnosisReport:
        await self.setup()
        # Strip raw PII originals from persisted audit payload so stored DB rows never retain raw PII.
        sanitized_dict = sanitize_for_logging(report.model_dump(by_alias=True))
        if isinstance(sanitized_dict, dict) and "piiMasking" in sanitized_dict:
            for finding in sanitized_dict["piiMasking"].get("findings", []):
                finding["original"] = finding.get("replacement", "[MASKED]")
        safe_report = AtsDiagnosisReport.model_validate(sanitized_dict)

        async with self._connect() as conn:
            await conn.execute(
                "INSERT INTO ats_diagnoses (diagnosis_id, user_id, report_json, created_at) VALUES (?, ?, ?, ?)",
                (safe_report.id, user_id, safe_report.model_dump_json(by_alias=True), _now_iso()),
            )
            await conn.commit()
        return safe_report

    async def get_latest_ats_diagnosis(self, user_id: str) -> AtsDiagnosisReport | None:
        await self.setup()
        async with self._connect() as conn:
            cursor = await conn.execute(
                "SELECT report_json FROM ats_diagnoses WHERE user_id = ? ORDER BY created_at DESC LIMIT 1",
                (user_id,),
            )
            row = await cursor.fetchone()
            return AtsDiagnosisReport.model_validate_json(row["report_json"]) if row else None

    async def record_telemetry(
        self,
        run_id: str,
        user_id: str,
        agent_name: str,
        model_name: str,
        input_tokens: int,
        output_tokens: int,
        latency_ms: float,
        estimated_cost_usd: float,
    ) -> None:
        await self.setup()
        safe_user_id = sanitize_for_logging(user_id)
        async with self._connect() as conn:
            await conn.execute(
                """
                INSERT INTO telemetry_runs
                    (run_id, user_id, agent_name, model_name, input_tokens, output_tokens, latency_ms, estimated_cost_usd, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    str(safe_user_id),
                    agent_name,
                    model_name,
                    input_tokens,
                    output_tokens,
                    latency_ms,
                    estimated_cost_usd,
                    _now_iso(),
                ),
            )
            await conn.commit()

    async def get_telemetry_summary(self, user_id: str | None = None) -> TelemetrySummary:
        await self.setup()
        where = "WHERE user_id = ?" if user_id else ""
        params = (user_id,) if user_id else ()
        async with self._connect() as conn:
            cursor = await conn.execute(
                f"""
                SELECT
                    COUNT(*) AS runs,
                    COALESCE(SUM(input_tokens), 0) AS input_tokens,
                    COALESCE(SUM(output_tokens), 0) AS output_tokens,
                    COALESCE(SUM(estimated_cost_usd), 0.0) AS cost,
                    COALESCE(AVG(latency_ms), 0.0) AS avg_latency
                FROM telemetry_runs {where}
                """,
                params,
            )
            totals = await cursor.fetchone()

            by_agent_cursor = await conn.execute(
                f"""
                SELECT
                    agent_name,
                    COUNT(*) AS runs,
                    COALESCE(SUM(input_tokens), 0) AS input_tokens,
                    COALESCE(SUM(output_tokens), 0) AS output_tokens,
                    COALESCE(SUM(estimated_cost_usd), 0.0) AS cost,
                    COALESCE(AVG(latency_ms), 0.0) AS avg_latency
                FROM telemetry_runs {where}
                GROUP BY agent_name
                ORDER BY runs DESC
                """,
                params,
            )
            by_agent = [
                AgentTelemetryStats(
                    agent_name=r["agent_name"],
                    runs=int(r["runs"]),
                    input_tokens=int(r["input_tokens"]),
                    output_tokens=int(r["output_tokens"]),
                    estimated_cost_usd=round(float(r["cost"]), 6),
                    avg_latency_ms=round(float(r["avg_latency"]), 2),
                )
                for r in await by_agent_cursor.fetchall()
            ]

            return TelemetrySummary(
                total_runs=int(totals["runs"]) if totals else 0,
                total_input_tokens=int(totals["input_tokens"]) if totals else 0,
                total_output_tokens=int(totals["output_tokens"]) if totals else 0,
                estimated_cost_usd=round(float(totals["cost"]), 6) if totals else 0.0,
                avg_latency_ms=round(float(totals["avg_latency"]), 2) if totals else 0.0,
                by_agent=by_agent,
            )


def get_career_db() -> CareerDB:
    global _db_singleton
    if _db_singleton is None:
        _db_singleton = CareerDB()
    return _db_singleton
