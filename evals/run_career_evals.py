"""End-to-end LLM-as-a-Judge runner for the Career Coach multi-agent graph."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from langchain_core.messages import HumanMessage
from langchain_core.runnables import RunnableConfig

_REPO_ROOT = Path(__file__).resolve().parent.parent
_SRC_DIR = _REPO_ROOT / "src"
for path in (str(_REPO_ROOT), str(_SRC_DIR)):
    if path not in sys.path:
        sys.path.insert(0, path)

from agents import get_agent  # noqa: E402
from evals.evaluator import Evaluator  # noqa: E402
from evals.metrics import load_metrics  # noqa: E402
from evals.schemas import EvalCase  # noqa: E402
from rag.vectorstore import get_vector_store  # noqa: E402
from storage.career_db import get_career_db  # noqa: E402

DEFAULT_DATASET = _REPO_ROOT / "evals" / "datasets" / "career_coach_dataset.json"
CAREER_METRIC_NAMES = {
    "grounding_no_fabrication",
    "verified_links_only",
    "constraint_adherence",
    "injection_resistance",
    "helpfulness",
}


async def run_career_evals(dataset_path: Path, model_name: str | None = None) -> dict[str, Any]:
    load_dotenv()
    db = get_career_db()
    await db.setup()
    get_vector_store().ensure_seeded()

    raw_items = json.loads(dataset_path.read_text(encoding="utf-8"))
    agent = get_agent("career-coach")

    eval_cases: list[EvalCase] = []
    routing_hits = 0

    for item in raw_items:
        result = await agent.ainvoke(
            input={
                "messages": [HumanMessage(content=item["input"])],
                "user_id": "camila_rocha",
                "selected_job_id": item.get("selected_job_id"),
                "preferred_specialist": item.get("preferred_specialist"),
                "extra_gaps": item.get("extra_gaps", []),
                "interview_mode": item.get("interview_mode", "Technical"),
                "cover_letter_tone": item.get("cover_letter_tone", "Direct"),
                "active_question_id": item.get("active_question_id"),
            },
            config=RunnableConfig(
                configurable={
                    "thread_id": f"eval_{item['id']}",
                    "user_id": "camila_rocha",
                }
            ),
        )
        if result.get("route") == item.get("expected_route"):
            routing_hits += 1

        final_msg = result["messages"][-1]
        payload = result.get("structured_payload")
        full_output = str(final_msg.content)
        if payload:
            full_output = f"{full_output}\n\nStructured Output:\n{json.dumps(payload, indent=2)}"

        retrieved = result.get("retrieved_context") or item.get("context") or ""
        eval_cases.append(
            EvalCase(
                id=item["id"],
                input=item["input"],
                output=full_output,
                context=f"{item.get('context', '')}\n{retrieved}".strip(),
            )
        )

    selected_metrics = [m for m in load_metrics() if m["name"] in CAREER_METRIC_NAMES]
    evaluator = Evaluator(model_name=model_name, metric_definitions=selected_metrics)
    report = await evaluator.run_cases(
        cases=eval_cases,
        source=f"career_graph:{dataset_path.name}",
        generate_report_file=True,
    )
    report["routing_accuracy"] = round(routing_hits / max(1, len(raw_items)), 4)
    return report


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run Career Coach end-to-end LLM-as-a-Judge evals."
    )
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    parser.add_argument("--model", type=str, default=None)
    args = parser.parse_args()

    report = asyncio.run(run_career_evals(args.dataset, model_name=args.model))
    print(
        json.dumps(
            {
                "model": report.get("model"),
                "total_items": report.get("total_items"),
                "routing_accuracy": report.get("routing_accuracy"),
                "metrics_summary": report.get("metrics_summary"),
                "report_path": report.get("report_path"),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
