"""Canonical Pydantic contracts shared across Career Coach agents, API routes, and UI."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

AgentId = Literal["job-hunter", "gaps-guide", "interview-coach", "cover-letter"]
PipelineStage = Literal["recommended", "saved", "applied", "in_progress"]
WorkModel = Literal["Remote", "Hybrid", "On-site"]
Seniority = Literal["Junior", "Mid-level", "Senior"]
CompanyType = Literal[
    "Product SaaS",
    "Fintech",
    "AI Infrastructure",
    "Consulting",
    "E-commerce",
    "Developer Tools",
]
RejectionReasonId = Literal[
    "salary_range",
    "work_model_contradiction",
    "stack_mismatch",
    "seniority_mismatch",
    "company_type",
]


class CamelModel(BaseModel):
    """Base schema serializing to camelCase JSON to match frontend TypeScript interfaces."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class HardConstraints(CamelModel):
    work_model: WorkModel | Literal["Any"] = "Remote"
    seniority: Seniority | Literal["Any"] = "Mid-level"
    required_stack: list[str] = Field(default_factory=lambda: ["Python"])
    min_salary_usd: int = 80000


class CandidateProject(CamelModel):
    id: str
    name: str
    role: str
    period: str
    summary: str
    verified_metrics: str
    skills: list[str]
    resume_excerpt: str


class CandidateProfile(CamelModel):
    user_id: str
    name: str
    headline: str
    location: str
    current_resume_file_name: str
    raw_resume_text: str
    skills: list[str]
    projects: list[CandidateProject]
    constraints: HardConstraints


class JobListing(CamelModel):
    id: str
    title: str
    company: str
    company_type: CompanyType = "Product SaaS"
    work_model: WorkModel = "Remote"
    advertised_work_model: WorkModel = "Remote"
    seniority: Seniority = "Mid-level"
    location: str = "Remote"
    salary_range: str = "Salary unlisted"
    salary_min_usd: int = 90000
    posted_at: str = "Recently"
    original_url: str
    stack: list[str] = Field(default_factory=list)
    mandatory_keywords: list[str] = Field(default_factory=list)
    description: str
    short_reason: str = ""
    resume_excerpt: str = ""
    job_excerpt: str = ""
    missing_gaps: list[str] = Field(default_factory=list)
    met_requirements_count: int = 0
    total_requirements_count: int = 0
    source_ats: str = "snapshot"
    prompt_injection_flagged: bool = False


class LearnedRule(CamelModel):
    id: str
    user_id: str
    reason_id: RejectionReasonId
    label: str
    attribute_key: Literal["companyType", "stack", "workModel", "seniority", "salary"]
    attribute_value: str
    source_job_title: str
    source_company: str
    created_at: str
    origin: Literal["explicit_reason", "weak_signal_recurrence"]
    active: bool = True


class WeakSignalRecord(CamelModel):
    id: str
    attribute_key: Literal["companyType"] = "companyType"
    attribute_value: str
    count: int
    threshold: int = 3
    job_ids: list[str]
    last_updated_at: str


class SecurityReviewItem(CamelModel):
    job: JobListing
    detected_patterns: list[str]
    sanitized_summary: str


class RankedJobResult(CamelModel):
    job: JobListing
    met_count: int
    total_count: int
    demoted_by_rule: LearnedRule | None = None
    contradiction_detected: bool = False


class PiiFinding(CamelModel):
    type: Literal["CPF", "PHONE", "EMAIL", "ADDRESS"]
    original: str
    replacement: str


class PiiMaskResult(CamelModel):
    masked_text: str
    findings: list[PiiFinding] = Field(default_factory=list)


class AtsSuggestion(CamelModel):
    id: str
    section: str
    recommendation: str
    original_resume_evidence: str
    target_requirement: str


class BlockedFabrication(CamelModel):
    requirement: str
    reason: str
    recommended_action: str


class ParsingAlert(CamelModel):
    severity: Literal["pass", "warning"]
    title: str
    detail: str


class AtsDiagnosisReport(CamelModel):
    id: str
    created_at: str
    resume_file_name: str
    target_job_id: str | None = None
    target_job_title: str
    target_company: str
    is_external_job: bool
    parseability_passed: int
    parseability_total: int
    sections_found: int
    sections_total: int
    parsing_alerts: list[ParsingAlert]
    matched_terms: list[str]
    missing_gaps: list[str]
    honest_suggestions: list[AtsSuggestion]
    blocked_fabrications: list[BlockedFabrication]
    pii_masking: PiiMaskResult
    injection_detected: bool
    injection_patterns: list[str] = Field(default_factory=list)


class StudyResource(CamelModel):
    id: str
    skill: str
    title: str
    provider: str
    format: Literal["Official Docs", "Course", "Hands-on Guide"]
    duration: str
    url: str
    verified_date: str
    summary: str


class StudyGapTrack(CamelModel):
    gap: str
    priority: Literal["High", "Medium"]
    resources: list[StudyResource] = Field(default_factory=list)
    uncataloged_notice: str | None = None


class RubricCriterion(CamelModel):
    id: str
    name: str
    description: str
    keywords: list[str]


class InterviewQuestion(CamelModel):
    id: str
    role_track: str
    mode: Literal["Technical", "Behavioral"]
    question: str
    rubric_label: str
    criteria: list[RubricCriterion]
    related_project_ids: list[str]
    starter_hint: str


class MetCriterion(CamelModel):
    name: str
    evidence: str


class AnswerGap(CamelModel):
    name: str
    guidance: str


class ProjectCoaching(CamelModel):
    project_name: str
    suggestion: str
    verified_metrics: str


class InterviewEvaluation(CamelModel):
    question_id: str
    rubric_label: str
    met_criteria: list[MetCriterion]
    answer_gaps: list[AnswerGap]
    project_coaching: ProjectCoaching


class EvidenceLink(CamelModel):
    claim: str
    resume_source: str


class CoverLetterDraft(CamelModel):
    job_title: str
    company: str
    tone: Literal["Direct", "Concise"]
    paragraphs: list[str]
    evidence_links: list[EvidenceLink]
    pii_audit_summary: str
    masked_log_preview: str


class JobSummaryItem(CamelModel):
    id: str
    title: str
    company: str
    fit_label: str
    reason: str


class JobsSummaryPayload(CamelModel):
    kind: Literal["jobs-summary"] = "jobs-summary"
    jobs: list[JobSummaryItem]


class StudyPlanPayload(CamelModel):
    kind: Literal["study-plan"] = "study-plan"
    job_title: str
    company: str
    tracks: list[StudyGapTrack]


class InterviewPromptPayload(CamelModel):
    kind: Literal["interview-prompt"] = "interview-prompt"
    question: InterviewQuestion
    target_company: str


class InterviewFeedbackPayload(CamelModel):
    kind: Literal["interview-feedback"] = "interview-feedback"
    evaluation: InterviewEvaluation
    total_criteria: int


class CoverLetterPayload(CamelModel):
    kind: Literal["cover-letter"] = "cover-letter"
    draft: CoverLetterDraft


CoachMessagePayload = (
    JobsSummaryPayload
    | StudyPlanPayload
    | InterviewPromptPayload
    | InterviewFeedbackPayload
    | CoverLetterPayload
)


class CoachMessage(CamelModel):
    id: str
    sender: Literal["user", "specialist"]
    agent_id: AgentId | None = None
    routing_note: str | None = None
    text: str
    timestamp: str
    payload: CoachMessagePayload | None = None


class AgentTelemetryStats(CamelModel):
    agent_name: str
    runs: int
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: float
    avg_latency_ms: float


class TelemetrySummary(CamelModel):
    total_runs: int
    total_input_tokens: int
    total_output_tokens: int
    estimated_cost_usd: float
    avg_latency_ms: float
    by_agent: list[AgentTelemetryStats] = Field(default_factory=list)


class WorkspaceStateResponse(CamelModel):
    profile: CandidateProfile
    ranked_jobs: list[RankedJobResult]
    quarantined_jobs: list[SecurityReviewItem]
    filtered_out_by_constraints_count: int
    all_jobs: list[JobListing]
    job_stages: dict[str, PipelineStage]
    in_progress_labels: dict[str, str]
    learned_rules: list[LearnedRule]
    weak_signals: list[WeakSignalRecord]
    hidden_job_ids: list[str]
    saved_diagnosis: AtsDiagnosisReport | None = None
    interview_questions: list[InterviewQuestion]
    telemetry: TelemetrySummary


class ExternalJobCreateRequest(CamelModel):
    raw_text: str = Field(min_length=10)
    override_title: str | None = None
    override_company: str | None = None
    source_url: str | None = None
    stage: PipelineStage = "saved"


class ExternalJobCreateResponse(CamelModel):
    job: JobListing
    injection_detected: bool
    notice: str


class StageUpdateRequest(CamelModel):
    stage: PipelineStage
    in_progress_label: str | None = None


class RejectJobRequest(CamelModel):
    reason_id: RejectionReasonId | None = None


class RejectJobResponse(CamelModel):
    learned_rules: list[LearnedRule]
    weak_signals: list[WeakSignalRecord]
    hidden_job_ids: list[str]
    promoted_rule: LearnedRule | None = None
    notice: str


class CoachChatRequest(CamelModel):
    user_id: str
    thread_id: str
    message: str
    selected_job_id: str | None = None
    preferred_specialist: AgentId | None = None
    extra_gaps: list[str] = Field(default_factory=list)
    interview_mode: Literal["Technical", "Behavioral"] = "Technical"
    cover_letter_tone: Literal["Direct", "Concise"] = "Direct"
    active_question_id: str | None = None
