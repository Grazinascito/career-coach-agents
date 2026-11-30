"""Input sanitization and intelligent intent routing node for Career Coach."""

from __future__ import annotations

import logging
import re
from typing import Any

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.runnables import RunnableConfig
from pydantic import BaseModel, Field

from agents.career_coach.state import CareerCoachState
from core.llm import get_deterministic_model
from core.settings import settings
from schema.career import AgentId
from schema.models import FakeModelName
from security.injection import scan_prompt_injection
from security.pii import mask_pii

logger = logging.getLogger(__name__)

_ROUTING_LABELS: dict[AgentId, str] = {
    "job-hunter": "Job Hunter took over this request",
    "gaps-guide": "Study Guide took over this request",
    "interview-coach": "Interview Coach took over this request",
    "cover-letter": "Cover Letter Writer took over this request",
}


class RouteDecision(BaseModel):
    agent: AgentId = Field(description="Selected specialist agent ID.")
    rationale: str = Field(description="Short plain-language reason for routing.")


def keyword_route(prompt: str) -> tuple[AgentId, str]:
    normalized = prompt.lower()
    if re.search(
        r"\b(cover letter|motivation letter|application letter|carta de apresent|draft a letter|write a letter|draft cover)\b",
        normalized,
    ):
        return "cover-letter", _ROUTING_LABELS["cover-letter"]
    if re.search(
        r"\b(interview|mock|rubric|behavioral|behavioural|practice question|star method|simulat|ask me a question)\b",
        normalized,
    ):
        return "interview-coach", _ROUTING_LABELS["interview-coach"]
    if re.search(
        r"\b(gap|study|learn|course|track|roadmap|link|tutorial|upskill|langgraph|kubernetes|evals|build skill)\b",
        normalized,
    ):
        return "gaps-guide", _ROUTING_LABELS["gaps-guide"]
    return "job-hunter", _ROUTING_LABELS["job-hunter"]


def _latest_human_text(state: CareerCoachState) -> str:
    for msg in reversed(state.get("messages", [])):
        if isinstance(msg, HumanMessage) or getattr(msg, "type", None) == "human":
            return str(msg.content)
    return ""


async def sanitize_input_node(state: CareerCoachState, config: RunnableConfig) -> dict[str, Any]:
    """Hydrate request metadata from RunnableConfig and apply PII + injection checks."""
    configurable = config.get("configurable", {})
    raw_text = _latest_human_text(state)
    pii_result = mask_pii(raw_text)
    injection_result = scan_prompt_injection(raw_text)

    updates: dict[str, Any] = {
        "user_id": state.get("user_id") or configurable.get("user_id") or "camila_rocha",
        "selected_job_id": state.get("selected_job_id") or configurable.get("selected_job_id"),
        "preferred_specialist": (
            state.get("preferred_specialist") or configurable.get("preferred_specialist")
        ),
        "extra_gaps": state.get("extra_gaps") or configurable.get("extra_gaps") or [],
        "interview_mode": state.get("interview_mode")
        or configurable.get("interview_mode")
        or "Technical",
        "cover_letter_tone": state.get("cover_letter_tone")
        or configurable.get("cover_letter_tone")
        or "Direct",
        "active_question_id": state.get("active_question_id")
        or configurable.get("active_question_id"),
        "pii_masked": len(pii_result.findings) > 0,
        "injection_detected": injection_result.detected,
    }
    return updates


async def router_node(state: CareerCoachState, config: RunnableConfig) -> dict[str, Any]:
    """Select the right specialist agent using explicit UI shortcuts or LLM intent routing."""
    preferred = state.get("preferred_specialist")
    if preferred in _ROUTING_LABELS:
        return {
            "route": preferred,
            "routing_note": "Opened from your workspace",
            "is_interview_answer": False,
        }

    text = _latest_human_text(state)
    is_behavioral = bool(re.search(r"behavioral|behavioural", text, re.IGNORECASE))
    is_explicit_switch = bool(
        re.search(
            r"\b(study plan|cover letter|find more|find remote|show my study|ask me a)\b",
            text,
            re.IGNORECASE,
        )
    )
    active_q = state.get("active_question_id")
    if active_q and not is_explicit_switch and not is_behavioral and len(text.strip()) >= 25:
        return {
            "route": "interview-coach",
            "routing_note": "Graded against role rubric",
            "is_interview_answer": True,
        }

    selected_model = (
        config.get("configurable", {}).get("model")
        or settings.ROUTER_MODEL
        or settings.DEFAULT_MODEL
    )
    if (
        not settings.USE_FAKE_MODEL
        and selected_model is not None
        and selected_model != FakeModelName.FAKE
    ):
        try:
            model = get_deterministic_model(selected_model)
            structured = model.with_structured_output(RouteDecision)
            system_prompt = (
                "You are an intent router for a career coaching platform. "
                "Classify the user request into exactly one specialist:\n"
                "- 'job-hunter': searching, filtering, or ranking job openings.\n"
                "- 'gaps-guide': skill gaps, courses, tutorials, study plans, learning tracks.\n"
                "- 'interview-coach': mock interview questions, STAR behavioral prep, rubric feedback.\n"
                "- 'cover-letter': drafting or rewriting a cover letter or application note."
            )
            result = await structured.ainvoke(
                [SystemMessage(content=system_prompt), HumanMessage(content=text[:1200])]
            )
            decision = (
                result
                if isinstance(result, RouteDecision)
                else RouteDecision.model_validate(result)
            )
            return {
                "route": decision.agent,
                "routing_note": _ROUTING_LABELS[decision.agent],
                "is_interview_answer": False,
                "interview_mode": "Behavioral"
                if is_behavioral
                else state.get("interview_mode", "Technical"),
            }
        except Exception as exc:
            logger.debug("Router LLM fallback to keyword routing: %s", exc)

    agent_id, note = keyword_route(text)
    return {
        "route": agent_id,
        "routing_note": note,
        "is_interview_answer": False,
        "interview_mode": "Behavioral"
        if is_behavioral
        else state.get("interview_mode", "Technical"),
    }
