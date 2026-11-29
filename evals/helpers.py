"""Helper functions for formatting inputs, aggregating scores, and writing eval reports."""

import json
import logging
from datetime import datetime
from pathlib import Path
from typing import Any

from evals.schemas import EvalCase, ScoreSchema

logger = logging.getLogger(__name__)

REPORTS_DIR = Path(__file__).resolve().parent / "reports"


def format_messages(messages: list[dict[str, Any]]) -> str:
    """Format a list of LangChain/LangGraph message dictionaries into plain text."""
    formatted_messages: list[str] = []
    for idx, message in enumerate(messages):
        msg_type = message.get("type", "unknown")
        if msg_type == "tool":
            args: Any = {}
            if idx > 0:
                previous_message = messages[idx - 1]
                tool_calls = previous_message.get("additional_kwargs", {}).get("tool_calls", [])
                if tool_calls:
                    args = tool_calls[0].get("function", {}).get("arguments", {})
                else:
                    prev_tool_calls = previous_message.get("tool_calls") or []
                    args = prev_tool_calls[0].get("args", {}) if prev_tool_calls else {}
            content = str(message.get("content") or "")
            tool_name = message.get("name", "tool")
            if len(content) > 100:
                formatted_messages.append(f"tool {tool_name} input: {args} {content[:100]}...")
            else:
                formatted_messages.append(f"tool {tool_name}: {content}")
        elif message.get("content"):
            formatted_messages.append(f"{msg_type}: {message['content']}")
    return "\n".join(formatted_messages)


def get_input_output(trace: Any) -> tuple[str | None, str | None]:
    """Extract formatted input and output strings from a Langfuse trace object."""
    trace_output = getattr(trace, "output", None)
    if not isinstance(trace_output, dict):
        return None, None
    messages = trace_output.get("messages", [])
    if len(messages) < 2:
        return None, None
    input_messages = messages[:-1]
    output_message = messages[-1]
    return format_messages(input_messages), format_messages([output_message])


def load_dataset(dataset_path: str | Path) -> list[EvalCase]:
    """Load and validate evaluation cases from a JSON file."""
    path = Path(dataset_path)
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError(f"Expected a JSON list of evaluation cases in {path}")
    return [EvalCase.model_validate(item) for item in raw]


def initialize_report(model_name: str, source: str) -> dict[str, Any]:
    """Initialize the evaluation report dictionary."""
    return {
        "timestamp": datetime.now().isoformat(),
        "model": model_name,
        "source": source,
        "total_items": 0,
        "successful_items": 0,
        "failed_items": 0,
        "duration_seconds": 0.0,
        "metrics_summary": {},
        "successful_items_details": [],
        "failed_items_details": [],
        "report_path": None,
    }


def initialize_metrics_summary(
    report: dict[str, Any],
    metric_definitions: list[dict[str, str]],
) -> None:
    """Initialize per-metric summary counters in the report."""
    for metric in metric_definitions:
        report["metrics_summary"][metric["name"]] = {
            "success_count": 0,
            "failure_count": 0,
            "avg_score": 0.0,
        }


def update_success_metrics(
    report: dict[str, Any],
    item_id: str,
    metric_name: str,
    score: ScoreSchema,
    item_results: dict[str, Any],
) -> None:
    """Record a successful metric score for a single evaluation item."""
    item_results[item_id]["metrics_succeeded"] += 1
    item_results[item_id]["metrics_results"][metric_name] = {
        "success": True,
        "score": score.score,
        "reasoning": score.reasoning,
    }
    report["metrics_summary"][metric_name]["success_count"] += 1
    report["metrics_summary"][metric_name]["avg_score"] += score.score


def update_failure_metrics(
    report: dict[str, Any],
    item_id: str,
    metric_name: str,
    item_results: dict[str, Any],
) -> None:
    """Record a failed metric evaluation for a single item."""
    item_results[item_id]["metrics_results"][metric_name] = {"success": False}
    report["metrics_summary"][metric_name]["failure_count"] += 1


def process_item_results(
    report: dict[str, Any],
    item_id: str,
    item_results: dict[str, Any],
    metrics_count: int,
) -> None:
    """Finalize pass/fail accounting for a single evaluated item."""
    result = item_results[item_id]
    if result["metrics_succeeded"] == metrics_count:
        result["success"] = True
        report["successful_items"] += 1
        report["successful_items_details"].append(
            {
                "item_id": item_id,
                "metrics_results": result["metrics_results"],
            }
        )
    else:
        report["failed_items"] += 1
        report["failed_items_details"].append(
            {
                "item_id": item_id,
                "metrics_evaluated": result["metrics_evaluated"],
                "metrics_succeeded": result["metrics_succeeded"],
                "metrics_results": result["metrics_results"],
            }
        )


def calculate_avg_scores(report: dict[str, Any]) -> None:
    """Compute rounded average scores across all successful metric evaluations."""
    for data in report["metrics_summary"].values():
        if data["success_count"] > 0:
            data["avg_score"] = round(data["avg_score"] / data["success_count"], 3)


def generate_report(report: dict[str, Any], output_dir: Path = REPORTS_DIR) -> Path:
    """Write the evaluation report as a timestamped JSON file."""
    output_dir.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    report_path = output_dir / f"evaluation_report_{timestamp}.json"
    report["report_path"] = str(report_path)
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    logger.info("Evaluation report written to %s", report_path)
    return report_path
