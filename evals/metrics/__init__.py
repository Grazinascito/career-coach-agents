"""Metric prompt loader for LLM-as-a-Judge evaluations."""

from pathlib import Path

PROMPTS_DIR = Path(__file__).parent / "prompts"


def load_metrics(prompts_dir: Path = PROMPTS_DIR) -> list[dict[str, str]]:
    """Load all markdown metric prompts from the prompts directory in sorted order."""
    loaded: list[dict[str, str]] = []
    for prompt_file in sorted(prompts_dir.glob("*.md")):
        loaded.append(
            {
                "name": prompt_file.stem,
                "prompt": prompt_file.read_text(encoding="utf-8").strip(),
            }
        )
    return loaded


metrics: list[dict[str, str]] = load_metrics()
