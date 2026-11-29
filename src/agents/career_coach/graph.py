"""Compiled LangGraph StateGraph for the Career Coach multi-agent workflow."""

from typing import Literal

from langgraph.graph import END, StateGraph

from agents.career_coach.revisor import revisor_node
from agents.career_coach.router import router_node, sanitize_input_node
from agents.career_coach.specialists import (
    cover_letter_node,
    gaps_guide_node,
    interview_coach_node,
    job_hunter_node,
)
from agents.career_coach.state import CareerCoachState


def _select_specialist(
    state: CareerCoachState,
) -> Literal["job-hunter", "gaps-guide", "interview-coach", "cover-letter"]:
    return state.get("route", "job-hunter")


workflow = StateGraph(CareerCoachState)
workflow.add_node("sanitize_input", sanitize_input_node)
workflow.add_node("router", router_node)
workflow.add_node("job-hunter", job_hunter_node)
workflow.add_node("gaps-guide", gaps_guide_node)
workflow.add_node("interview-coach", interview_coach_node)
workflow.add_node("cover-letter", cover_letter_node)
workflow.add_node("revisor", revisor_node)

workflow.set_entry_point("sanitize_input")
workflow.add_edge("sanitize_input", "router")
workflow.add_conditional_edges(
    "router",
    _select_specialist,
    {
        "job-hunter": "job-hunter",
        "gaps-guide": "gaps-guide",
        "interview-coach": "interview-coach",
        "cover-letter": "cover-letter",
    },
)
workflow.add_edge("job-hunter", "revisor")
workflow.add_edge("gaps-guide", "revisor")
workflow.add_edge("interview-coach", "revisor")
workflow.add_edge("cover-letter", "revisor")
workflow.add_edge("revisor", END)

career_coach = workflow.compile()
