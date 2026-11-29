"""LLM-as-a-Judge evaluator adapted for agent-service-toolkit (Claude / LangChain)."""

import asyncio
import logging
import os
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from langchain_anthropic import ChatAnthropic
from langchain_core.messages import HumanMessage, SystemMessage

from evals.helpers import (
    REPORTS_DIR,
    calculate_avg_scores,
    generate_report,
    get_input_output,
    initialize_metrics_summary,
    initialize_report,
    load_dataset,
    process_item_results,
    update_failure_metrics,
    update_success_metrics,
)
from evals.metrics import metrics as default_metrics
from evals.schemas import EvalCase, ScoreSchema

logger = logging.getLogger(__name__)

_SRC_DIR = str(Path(__file__).resolve().parent.parent / "src")
if _SRC_DIR not in sys.path:
    sys.path.insert(0, _SRC_DIR)


def resolve_judge_model(model_name: str | None = None) -> tuple[Any, str]:
    """Resolve the LangChain judge model using career-coach-agents settings.

    Preference order:
    1. Explicit `model_name` argument or `EVALUATION_LLM` environment variable.
    2. `AnthropicModelName.SONNET_5` when `ANTHROPIC_API_KEY` is configured.
    3. `settings.DEFAULT_MODEL` (e.g., local Ollama, Groq, OpenRouter, or Fake).
    """
    from core.llm import _MODEL_TABLE, get_deterministic_model
    from core.settings import settings
    from schema.models import AnthropicModelName, OllamaModelName

    requested = model_name or os.getenv("EVALUATION_LLM")
    if requested:
        for enum_member, value in _MODEL_TABLE.items():
            if requested in (value, str(enum_member)):
                return get_deterministic_model(enum_member), value
        if requested.startswith("claude-"):
            return ChatAnthropic(model_name=requested), requested
        if settings.OLLAMA_MODEL and requested == settings.OLLAMA_MODEL:
            return get_deterministic_model(OllamaModelName.OLLAMA_GENERIC), requested
        raise ValueError(f"Unsupported evaluation model: {requested}")

    if settings.ANTHROPIC_API_KEY and not settings.USE_FAKE_MODEL:
        return get_deterministic_model(
            AnthropicModelName.SONNET_5
        ), AnthropicModelName.SONNET_5.value

    if settings.DEFAULT_MODEL is None:
        raise ValueError("No evaluation model available. Configure OLLAMA_MODEL or an API key.")
    display = (
        settings.OLLAMA_MODEL
        if settings.DEFAULT_MODEL == OllamaModelName.OLLAMA_GENERIC and settings.OLLAMA_MODEL
        else str(settings.DEFAULT_MODEL.value)
    )
    return get_deterministic_model(settings.DEFAULT_MODEL), display


class Evaluator:
    """Evaluates agent outputs against markdown rubric metrics using LLM-as-a-Judge.

    Supports two execution modes:
    - Offline evaluation over a local JSON dataset (`run_dataset`).
    - Trace evaluation over unscored Langfuse traces (`run_langfuse`).
    """

    def __init__(
        self,
        judge_model: Any | None = None,
        model_name: str | None = None,
        metric_definitions: list[dict[str, str]] | None = None,
        sleep_seconds: float = 0.0,
        max_retries: int = 3,
        retry_delay_seconds: float = 2.0,
        langfuse_client: Any | None = None,
    ) -> None:
        if judge_model is not None:
            self.judge_model = judge_model
            self.model_name = (
                model_name
                or getattr(judge_model, "model", None)
                or getattr(judge_model, "model_name", "custom-judge")
            )
        else:
            self.judge_model, self.model_name = resolve_judge_model(model_name)

        self.structured_judge = self.judge_model.with_structured_output(ScoreSchema)
        self.metrics = metric_definitions if metric_definitions is not None else default_metrics
        self.sleep_seconds = sleep_seconds
        self.max_retries = max_retries
        self.retry_delay_seconds = retry_delay_seconds
        self._langfuse_client = langfuse_client
        self.report: dict[str, Any] = {}

    async def run_dataset(
        self,
        dataset_path: str | Path,
        generate_report_file: bool = True,
        report_dir: Path = REPORTS_DIR,
    ) -> dict[str, Any]:
        """Evaluate all cases in a local JSON dataset file."""
        cases = load_dataset(dataset_path)
        return await self.run_cases(
            cases=cases,
            source=f"dataset:{dataset_path}",
            generate_report_file=generate_report_file,
            report_dir=report_dir,
        )

    async def run_cases(
        self,
        cases: list[EvalCase],
        source: str = "cases",
        generate_report_file: bool = True,
        report_dir: Path = REPORTS_DIR,
    ) -> dict[str, Any]:
        """Evaluate an in-memory list of EvalCase items against all configured metrics."""
        start_time = time.time()
        self.report = initialize_report(self.model_name, source=source)
        initialize_metrics_summary(self.report, self.metrics)
        self.report["total_items"] = len(cases)

        item_results: dict[str, Any] = {}
        for case in cases:
            item_results[case.id] = {
                "success": False,
                "metrics_evaluated": 0,
                "metrics_succeeded": 0,
                "metrics_results": {},
            }

            for metric in self.metrics:
                metric_name = metric["name"]
                score = await self._evaluate_metric(
                    metric=metric,
                    user_input=case.input,
                    output=case.output,
                    context=case.context,
                )
                if score is not None:
                    update_success_metrics(self.report, case.id, metric_name, score, item_results)
                else:
                    update_failure_metrics(self.report, case.id, metric_name, item_results)
                item_results[case.id]["metrics_evaluated"] += 1

            process_item_results(self.report, case.id, item_results, len(self.metrics))
            if self.sleep_seconds > 0:
                await asyncio.sleep(self.sleep_seconds)

        self.report["duration_seconds"] = round(time.time() - start_time, 2)
        calculate_avg_scores(self.report)

        if generate_report_file:
            generate_report(self.report, output_dir=report_dir)

        return self.report

    async def run_langfuse(
        self,
        hours_back: int = 24,
        limit: int = 100,
        generate_report_file: bool = True,
        report_dir: Path = REPORTS_DIR,
    ) -> dict[str, Any]:
        """Fetch unscored traces from Langfuse, score them, and upload scores back."""
        start_time = time.time()
        self.report = initialize_report(self.model_name, source="langfuse")
        initialize_metrics_summary(self.report, self.metrics)

        langfuse = self._get_langfuse_client()
        traces = self._fetch_unscored_traces(langfuse, hours_back=hours_back, limit=limit)
        self.report["total_items"] = len(traces)

        item_results: dict[str, Any] = {}
        for trace in traces:
            trace_id = trace.id
            item_results[trace_id] = {
                "success": False,
                "metrics_evaluated": 0,
                "metrics_succeeded": 0,
                "metrics_results": {},
            }

            formatted_input, formatted_output = get_input_output(trace)
            for metric in self.metrics:
                metric_name = metric["name"]
                if not formatted_input or not formatted_output:
                    update_failure_metrics(self.report, trace_id, metric_name, item_results)
                    item_results[trace_id]["metrics_evaluated"] += 1
                    continue

                score = await self._evaluate_metric(
                    metric=metric,
                    user_input=formatted_input,
                    output=formatted_output,
                )
                if score is not None:
                    self._push_to_langfuse(langfuse, trace_id, score, metric_name)
                    update_success_metrics(self.report, trace_id, metric_name, score, item_results)
                else:
                    update_failure_metrics(self.report, trace_id, metric_name, item_results)
                item_results[trace_id]["metrics_evaluated"] += 1

            process_item_results(self.report, trace_id, item_results, len(self.metrics))
            if self.sleep_seconds > 0:
                await asyncio.sleep(self.sleep_seconds)

        self.report["duration_seconds"] = round(time.time() - start_time, 2)
        calculate_avg_scores(self.report)

        if generate_report_file:
            generate_report(self.report, output_dir=report_dir)

        return self.report

    async def _evaluate_metric(
        self,
        metric: dict[str, str],
        user_input: str,
        output: str,
        context: str | None = None,
    ) -> ScoreSchema | None:
        """Invoke the structured judge model for a single metric with retries."""
        if not user_input or not output:
            logger.error("Skipping metric %s because input or output is empty", metric["name"])
            return None

        sections = [f"Input: {user_input}"]
        if context:
            sections.append(f"Retrieved Context: {context}")
        sections.append(f"Generation: {output}")
        human_payload = "\n\n".join(sections)

        messages = [
            SystemMessage(content=metric["prompt"]),
            HumanMessage(content=human_payload),
        ]

        for attempt in range(1, self.max_retries + 1):
            try:
                result = await self.structured_judge.ainvoke(messages)
                if isinstance(result, ScoreSchema):
                    return result
                return ScoreSchema.model_validate(result)
            except Exception as exc:
                logger.warning(
                    "Judge call failed for metric %s (attempt %d/%d): %s",
                    metric["name"],
                    attempt,
                    self.max_retries,
                    exc,
                )
                if attempt < self.max_retries and self.retry_delay_seconds > 0:
                    await asyncio.sleep(self.retry_delay_seconds)
        return None

    def _get_langfuse_client(self) -> Any:
        """Create or return the configured Langfuse client."""
        if self._langfuse_client is not None:
            return self._langfuse_client

        from langfuse import Langfuse

        from core.settings import settings

        if not settings.LANGFUSE_PUBLIC_KEY or not settings.LANGFUSE_SECRET_KEY:
            raise ValueError(
                "LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY must be set to evaluate Langfuse traces."
            )

        self._langfuse_client = Langfuse(
            public_key=settings.LANGFUSE_PUBLIC_KEY.get_secret_value(),
            secret_key=settings.LANGFUSE_SECRET_KEY.get_secret_value(),
            host=settings.LANGFUSE_HOST,
        )
        return self._langfuse_client

    def _fetch_unscored_traces(
        self,
        langfuse: Any,
        hours_back: int = 24,
        limit: int = 100,
    ) -> list[Any]:
        """Fetch recent traces from Langfuse that do not yet have scores."""
        since = datetime.now() - timedelta(hours=hours_back)
        try:
            response = langfuse.api.trace.list(
                from_timestamp=since,
                order_by="timestamp.asc",
                limit=limit,
            )
            traces = getattr(response, "data", [])
            return [trace for trace in traces if not getattr(trace, "scores", None)]
        except Exception as exc:
            logger.error("Failed to fetch Langfuse traces: %s", exc)
            return []

    @staticmethod
    def _push_to_langfuse(
        langfuse: Any,
        trace_id: str,
        score: ScoreSchema,
        metric_name: str,
    ) -> None:
        """Upload a numeric evaluation score back to Langfuse."""
        langfuse.create_score(
            trace_id=trace_id,
            name=metric_name,
            data_type="NUMERIC",
            value=score.score,
            comment=score.reasoning,
        )
