"""Command-line interface for running LLM-as-a-Judge evaluations."""

import argparse
import asyncio
import logging
from pathlib import Path
from typing import Any

from evals.evaluator import Evaluator

DEFAULT_DATASET = Path(__file__).resolve().parent / "datasets" / "sample_dataset.json"


def display_summary(report: dict[str, Any]) -> None:
    """Print a concise summary table of the evaluation run."""
    print("\n" + "=" * 60)
    print("Evaluation Summary".center(60))
    print("=" * 60)
    print(f"Model:        {report['model']}")
    print(f"Source:       {report['source']}")
    print(f"Duration:     {report['duration_seconds']}s")
    print(f"Total items:  {report['total_items']}")
    print(f"Succeeded:    {report['successful_items']}")
    print(f"Failed:       {report['failed_items']}")
    print("\nMetrics Summary:")
    for metric_name, data in report["metrics_summary"].items():
        total = data["success_count"] + data["failure_count"]
        pct = (data["success_count"] / total * 100) if total else 0.0
        print(f"  - {metric_name}: {pct:.1f}% succeeded, avg score = {data['avg_score']:.3f}")
    if report.get("report_path"):
        print(f"\nReport saved to: {report['report_path']}")


async def run_cli(args: argparse.Namespace) -> dict[str, Any]:
    """Execute the evaluator according to parsed CLI arguments."""
    evaluator = Evaluator(model_name=args.model, sleep_seconds=args.sleep)
    if args.source == "langfuse":
        report = await evaluator.run_langfuse(
            hours_back=args.hours_back,
            limit=args.limit,
            generate_report_file=not args.no_report,
        )
    else:
        report = await evaluator.run_dataset(
            dataset_path=args.dataset,
            generate_report_file=not args.no_report,
        )
    display_summary(report)
    return report


def build_parser() -> argparse.ArgumentParser:
    """Build the CLI argument parser."""
    parser = argparse.ArgumentParser(
        description="Run LLM-as-a-Judge evaluations over a local dataset or Langfuse traces."
    )
    parser.add_argument(
        "--source",
        choices=("dataset", "langfuse"),
        default="dataset",
        help="Evaluation data source (default: dataset).",
    )
    parser.add_argument(
        "--dataset",
        type=Path,
        default=DEFAULT_DATASET,
        help="Path to the local JSON evaluation dataset.",
    )
    parser.add_argument(
        "--model",
        type=str,
        default=None,
        help="Judge model override (for example: claude-sonnet-5 or claude-haiku-5-5).",
    )
    parser.add_argument(
        "--hours-back",
        type=int,
        default=24,
        help="Time window in hours when fetching Langfuse traces (default: 24).",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=100,
        help="Maximum number of Langfuse traces to fetch (default: 100).",
    )
    parser.add_argument(
        "--sleep",
        type=float,
        default=0.0,
        help="Optional pause in seconds between evaluated items (default: 0).",
    )
    parser.add_argument(
        "--no-report",
        action="store_true",
        help="Skip writing the JSON report file to evals/reports/.",
    )
    return parser


def main() -> None:
    """CLI entry point."""
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    args = build_parser().parse_args()
    asyncio.run(run_cli(args))


if __name__ == "__main__":
    main()
