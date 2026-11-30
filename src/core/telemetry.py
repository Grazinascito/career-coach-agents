"""Token usage, latency, and cost telemetry callback handler."""

import asyncio
import logging
import time
from typing import Any
from uuid import UUID

from langchain_core.callbacks import AsyncCallbackHandler
from langchain_core.outputs import LLMResult

logger = logging.getLogger(__name__)

# Approximate per-1M token pricing in USD for interview cost-tracking demos; local/fake models are $0.
MODEL_PRICING_PER_1M: dict[str, tuple[float, float]] = {
    "claude-haiku-5-5": (0.80, 4.00),
    "claude-sonnet-5": (3.00, 15.00),
    "claude-sonnet-5-5": (3.00, 15.00),
    "gpt-6-luna": (2.50, 10.00),
    "gpt-6.1-terra": (5.00, 15.00),
    "gemini-3.8-flash": (0.10, 0.40),
    "openai/gpt-oss-20b": (0.10, 0.30),
    "openai/gpt-oss-120b": (0.20, 0.60),
}


def estimate_cost_usd(model_name: str, input_tokens: int, output_tokens: int) -> float:
    lower = model_name.lower()
    if any(local in lower for local in ("ollama", "qwen", "llama", "fake", "custom")):
        return 0.0
    in_rate, out_rate = MODEL_PRICING_PER_1M.get(lower, (0.0, 0.0))
    cost = (input_tokens / 1_000_000) * in_rate + (output_tokens / 1_000_000) * out_rate
    return round(cost, 6)


class CostTelemetryCallbackHandler(AsyncCallbackHandler):
    """Collects token counts, latency, and estimated cost per LLM invocation."""

    def __init__(self, user_id: str, agent_name: str, db: Any | None = None) -> None:
        self.user_id = user_id
        self.agent_name = agent_name
        self.db = db
        self._start_times: dict[UUID, float] = {}
        self._model_names: dict[UUID, str] = {}

    async def on_chat_model_start(
        self,
        serialized: dict[str, Any],
        messages: list[list[Any]],
        *,
        run_id: UUID,
        **kwargs: Any,
    ) -> None:
        self._start_times[run_id] = time.perf_counter()
        invocation_params = kwargs.get("invocation_params") or {}
        model_name = (
            invocation_params.get("model")
            or invocation_params.get("model_name")
            or serialized.get("kwargs", {}).get("model")
            or serialized.get("kwargs", {}).get("model_name")
            or "unknown"
        )
        self._model_names[run_id] = str(model_name)

    async def on_llm_end(self, response: LLMResult, *, run_id: UUID, **kwargs: Any) -> None:
        started = self._start_times.pop(run_id, None)
        latency_ms = round((time.perf_counter() - started) * 1000, 2) if started else 0.0
        model_name = self._model_names.pop(run_id, "unknown")

        input_tokens = 0
        output_tokens = 0
        for gen_list in response.generations:
            for gen in gen_list:
                msg = getattr(gen, "message", None)
                usage = getattr(msg, "usage_metadata", None) if msg else None
                if isinstance(usage, dict):
                    input_tokens += int(usage.get("input_tokens", 0) or 0)
                    output_tokens += int(usage.get("output_tokens", 0) or 0)

        if input_tokens == 0 and output_tokens == 0 and response.llm_output:
            token_usage = response.llm_output.get("token_usage") or {}
            input_tokens = int(token_usage.get("prompt_tokens", 0) or 0)
            output_tokens = int(token_usage.get("completion_tokens", 0) or 0)

        estimated_cost = estimate_cost_usd(model_name, input_tokens, output_tokens)
        if self.db is not None:
            try:
                await asyncio.shield(
                    self.db.record_telemetry(
                        run_id=str(run_id),
                        user_id=self.user_id,
                        agent_name=self.agent_name,
                        model_name=model_name,
                        input_tokens=input_tokens,
                        output_tokens=output_tokens,
                        latency_ms=latency_ms,
                        estimated_cost_usd=estimated_cost,
                    )
                )
            except Exception as exc:
                logger.warning("Failed to record telemetry run %s: %s", run_id, exc)
