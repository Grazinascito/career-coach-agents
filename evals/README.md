# LLM-as-a-Judge Evaluations

This package adds an offline and trace-based LLM-as-a-Judge evaluation pipeline on top of `agent-service-toolkit`, adapted from the evaluation structure in `wassim249/fastapi-langgraph-agent-production-ready-template` and wired to LangChain and Claude (`langchain-anthropic`).

## Structure

- `evals/evaluator.py`: `Evaluator` class supporting structured judge scoring via LangChain (`with_structured_output(ScoreSchema)`).
- `evals/metrics/prompts/*.md`: Rubric prompts (`conciseness`, `hallucination`, `helpfulness`, `relevancy`, `toxicity`). Add any new `.md` file here to register a new metric automatically.
- `evals/helpers.py`: Dataset loading, Langfuse trace formatting, score aggregation, and JSON report generation.
- `evals/datasets/sample_dataset.json`: Example offline evaluation dataset.
- `evals/main.py`: Command-line runner.

## Usage

Run offline evaluations against the sample dataset using Claude (requires `ANTHROPIC_API_KEY` in `.env` or environment):

```bash
uv run python -m evals.main --dataset evals/datasets/sample_dataset.json
```

Override the judge model explicitly:

```bash
uv run python -m evals.main --dataset evals/datasets/sample_dataset.json --model claude-sonnet-5
```

Evaluate unscored traces from Langfuse (requires `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`):

```bash
uv run python -m evals.main --source langfuse --hours-back 24 --limit 50
```

Run the unit tests without making network calls:

```bash
uv run pytest tests/test_evals.py
```
