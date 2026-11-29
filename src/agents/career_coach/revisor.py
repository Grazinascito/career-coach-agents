"""Inline Revisor gate auditing URL grounding, PII masking, and injection safety."""

from __future__ import annotations

import re
from typing import Any

from langchain_core.messages import AIMessage

from agents.career_coach.state import CareerCoachState
from security.injection import scan_prompt_injection
from security.pii import contains_raw_pii, mask_pii

_URL_RE = re.compile(r"https?://[^\s\)\]>\"']+")


async def revisor_node(state: CareerCoachState) -> dict[str, Any]:
    """Validate specialist outputs against Responsible AI and RAG grounding rules."""
    notes: list[str] = []
    passed = True
    route = state.get("route")
    retrieved = state.get("retrieved_context", "")
    messages = list(state.get("messages", []))

    if not messages:
        return {"revisor_passed": True, "revisor_notes": []}

    last_msg = messages[-1]
    content = str(getattr(last_msg, "content", ""))

    # 1. Verify no unverified URLs appear in Study Guide text
    if route == "gaps-guide":
        urls_in_text = _URL_RE.findall(content)
        unverified = [url for url in urls_in_text if url.rstrip(".,") not in retrieved]
        if unverified:
            passed = False
            notes.append(f"Removed unverified URLs not present in RAG context: {unverified}")
            cleaned = content
            for bad in unverified:
                cleaned = cleaned.replace(bad, "[UNVERIFIED_LINK_REMOVED]")
            if isinstance(last_msg, AIMessage):
                last_msg = AIMessage(
                    id=last_msg.id,
                    content=cleaned,
                    additional_kwargs=dict(last_msg.additional_kwargs),
                )
                messages[-1] = last_msg

    # 2. Verify no raw PII remains in generated text or masked preview
    if contains_raw_pii(content):
        passed = False
        notes.append("Masked raw PII detected in specialist response.")
        if isinstance(last_msg, AIMessage):
            last_msg = AIMessage(
                id=last_msg.id,
                content=mask_pii(content).masked_text,
                additional_kwargs=dict(last_msg.additional_kwargs),
            )
            messages[-1] = last_msg

    # 3. Verify no injection directive bled through into response
    scan = scan_prompt_injection(content)
    if scan.detected:
        passed = False
        notes.append("Neutralized injection directive in response.")
        if isinstance(last_msg, AIMessage):
            last_msg = AIMessage(
                id=last_msg.id,
                content=scan.sanitized_text,
                additional_kwargs=dict(last_msg.additional_kwargs),
            )
            messages[-1] = last_msg

    return {
        "messages": messages[-1:] if not passed else [],
        "revisor_passed": passed,
        "revisor_notes": notes,
    }
