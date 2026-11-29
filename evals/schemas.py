"""Pydantic schemas for LLM-as-a-Judge evaluations."""

from pydantic import BaseModel, Field


class ScoreSchema(BaseModel):
    """Structured score returned by the judge model for a single metric."""

    score: float = Field(ge=0.0, le=1.0, description="Score between 0 and 1.")
    reasoning: str = Field(description="One-sentence explanation justifying the score.")


class EvalCase(BaseModel):
    """Single input/output case for offline dataset evaluation."""

    id: str = Field(description="Unique identifier for the evaluation case.")
    input: str = Field(description="User input or formatted conversation history.")
    output: str = Field(description="Agent response to evaluate.")
    context: str | None = Field(
        default=None,
        description="Optional retrieved RAG context provided to the agent.",
    )
