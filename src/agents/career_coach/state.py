"""Typed LangGraph state for the Career Coach multi-agent workflow."""

from typing import Any, Literal

from langgraph.graph import MessagesState
from langgraph.managed import RemainingSteps

from schema.career import AgentId


class CareerCoachState(MessagesState, total=False):
    user_id: str
    selected_job_id: str | None
    preferred_specialist: AgentId | None
    extra_gaps: list[str]
    interview_mode: Literal["Technical", "Behavioral"]
    cover_letter_tone: Literal["Direct", "Concise"]
    active_question_id: str | None
    is_interview_answer: bool

    route: AgentId
    routing_note: str
    retrieved_context: str
    structured_payload: dict[str, Any] | None

    revisor_passed: bool
    revisor_notes: list[str]
    pii_masked: bool
    injection_detected: bool
    remaining_steps: RemainingSteps
