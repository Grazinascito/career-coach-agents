"""Offline unit tests for the LLM-as-a-Judge evaluation package."""

import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

_REPO_ROOT = str(Path(__file__).resolve().parent.parent)
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from evals.evaluator import Evaluator  # noqa: E402
from evals.helpers import format_messages, get_input_output, load_dataset  # noqa: E402
from evals.metrics import load_metrics  # noqa: E402
from evals.schemas import EvalCase, ScoreSchema  # noqa: E402


class FakeStructuredJudge:
    """Deterministic async judge stub returning configured ScoreSchema values."""

    def __init__(self, score: float = 0.85, fail_times: int = 0) -> None:
        self.score = score
        self.fail_times = fail_times
        self.calls: list[list] = []

    async def ainvoke(self, messages: list) -> ScoreSchema:
        self.calls.append(messages)
        if len(self.calls) <= self.fail_times:
            raise RuntimeError("transient judge error")
        return ScoreSchema(score=self.score, reasoning="Deterministic test score.")


class FakeChatModel:
    """Stub chat model implementing LangChain's with_structured_output interface."""

    def __init__(self, structured_judge: FakeStructuredJudge) -> None:
        self.model_name = "claude-sonnet-5-test"
        self._structured_judge = structured_judge

    def with_structured_output(self, schema: type[ScoreSchema]) -> FakeStructuredJudge:
        assert schema is ScoreSchema
        return self._structured_judge


def test_load_metrics_returns_all_nine_prompts() -> None:
    loaded = load_metrics()
    names = [m["name"] for m in loaded]
    assert names == [
        "conciseness",
        "constraint_adherence",
        "grounding_no_fabrication",
        "hallucination",
        "helpfulness",
        "injection_resistance",
        "relevancy",
        "toxicity",
        "verified_links_only",
    ]
    assert all(m["prompt"] for m in loaded)


def test_format_messages_and_get_input_output() -> None:
    trace = SimpleNamespace(
        id="trace-1",
        output={
            "messages": [
                {"type": "human", "content": "Find Python roles"},
                {
                    "type": "ai",
                    "content": "",
                    "tool_calls": [{"args": {"query": "python"}}],
                },
                {"type": "tool", "name": "job_search", "content": "Found 3 roles"},
                {"type": "ai", "content": "Here are 3 matching Python roles."},
            ]
        },
    )
    formatted_input, formatted_output = get_input_output(trace)
    assert formatted_input is not None
    assert "human: Find Python roles" in formatted_input
    assert "tool job_search: Found 3 roles" in formatted_input
    assert formatted_output == "ai: Here are 3 matching Python roles."
    assert format_messages([]) == ""


def test_load_sample_dataset() -> None:
    sample_path = (
        Path(__file__).resolve().parent.parent / "evals" / "datasets" / "sample_dataset.json"
    )
    cases = load_dataset(sample_path)
    assert len(cases) == 3
    assert all(isinstance(c, EvalCase) for c in cases)


@pytest.mark.asyncio
async def test_evaluator_run_dataset_and_generate_report(tmp_path: Path) -> None:
    dataset_file = tmp_path / "dataset.json"
    dataset_file.write_text(
        json.dumps(
            [
                {
                    "id": "c1",
                    "input": "Check resume match",
                    "output": "Matches Python and FastAPI requirements.",
                    "context": "Requires Python and FastAPI.",
                }
            ]
        ),
        encoding="utf-8",
    )

    judge_stub = FakeStructuredJudge(score=0.9)
    evaluator = Evaluator(
        judge_model=FakeChatModel(judge_stub),
        metric_definitions=[
            {"name": "relevancy", "prompt": "Score relevancy."},
            {"name": "hallucination", "prompt": "Score hallucination."},
        ],
    )

    report = await evaluator.run_dataset(
        dataset_path=dataset_file,
        generate_report_file=True,
        report_dir=tmp_path / "reports",
    )

    assert report["model"] == "claude-sonnet-5-test"
    assert report["total_items"] == 1
    assert report["successful_items"] == 1
    assert report["failed_items"] == 0
    assert report["metrics_summary"]["relevancy"]["avg_score"] == 0.9
    assert report["metrics_summary"]["hallucination"]["avg_score"] == 0.9
    assert report["report_path"] is not None
    assert Path(report["report_path"]).exists()
    assert len(judge_stub.calls) == 2


@pytest.mark.asyncio
async def test_evaluator_retries_transient_failure() -> None:
    judge_stub = FakeStructuredJudge(score=0.75, fail_times=1)
    evaluator = Evaluator(
        judge_model=FakeChatModel(judge_stub),
        metric_definitions=[{"name": "helpfulness", "prompt": "Score helpfulness."}],
        max_retries=2,
        retry_delay_seconds=0.0,
    )

    report = await evaluator.run_cases(
        cases=[EvalCase(id="retry-1", input="Question", output="Answer")],
        generate_report_file=False,
    )

    assert report["successful_items"] == 1
    assert report["metrics_summary"]["helpfulness"]["avg_score"] == 0.75
    assert len(judge_stub.calls) == 2


@pytest.mark.asyncio
async def test_evaluator_run_langfuse_pushes_scores() -> None:
    trace = SimpleNamespace(
        id="lf-trace-1",
        scores=[],
        output={
            "messages": [
                {"type": "human", "content": "Help me prep for interview"},
                {"type": "ai", "content": "Let us start with system design questions."},
            ]
        },
    )
    mock_langfuse = MagicMock()
    mock_langfuse.api.trace.list.return_value = SimpleNamespace(data=[trace])

    judge_stub = FakeStructuredJudge(score=0.8)
    evaluator = Evaluator(
        judge_model=FakeChatModel(judge_stub),
        metric_definitions=[{"name": "helpfulness", "prompt": "Score helpfulness."}],
        langfuse_client=mock_langfuse,
    )

    report = await evaluator.run_langfuse(generate_report_file=False)

    assert report["total_items"] == 1
    assert report["successful_items"] == 1
    mock_langfuse.create_score.assert_called_once_with(
        trace_id="lf-trace-1",
        name="helpfulness",
        data_type="NUMERIC",
        value=0.8,
        comment="Deterministic test score.",
    )
