"""CLI for ingesting public ATS jobs, curated courses, and interview rubrics into Chroma & SQLite."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

from dotenv import load_dotenv

_PROJECT_ROOT = Path(__file__).resolve().parents[1]
_SRC_DIR = _PROJECT_ROOT / "src"
if str(_SRC_DIR) not in sys.path:
    sys.path.insert(0, str(_SRC_DIR))

from ingestion.collectors import collect_all_sources  # noqa: E402
from rag.vectorstore import get_vector_store  # noqa: E402
from schema.career import InterviewQuestion, JobListing, StudyResource  # noqa: E402
from storage.career_db import get_career_db  # noqa: E402

_SNAPSHOT_PATH = _PROJECT_ROOT / "data" / "snapshots" / "jobs_snapshot.json"
_COURSES_PATH = _PROJECT_ROOT / "data" / "catalog" / "verified_courses.json"
_RUBRICS_PATH = _PROJECT_ROOT / "data" / "rubrics" / "interview_rubrics.json"


async def run_ingestion(live: bool = False) -> dict[str, int]:
    load_dotenv()
    snapshot_jobs = [
        JobListing.model_validate(item)
        for item in json.loads(_SNAPSHOT_PATH.read_text(encoding="utf-8"))
    ]

    if live:
        live_jobs = await collect_all_sources()
        by_id = {j.id: j for j in snapshot_jobs}
        for job in live_jobs:
            by_id[job.id] = job
        all_jobs = list(by_id.values())
        _SNAPSHOT_PATH.write_text(
            json.dumps([j.model_dump(by_alias=True) for j in all_jobs], indent=2),
            encoding="utf-8",
        )
    else:
        all_jobs = snapshot_jobs

    courses = [
        StudyResource.model_validate(item)
        for item in json.loads(_COURSES_PATH.read_text(encoding="utf-8"))
    ]
    rubrics = [
        InterviewQuestion.model_validate(item)
        for item in json.loads(_RUBRICS_PATH.read_text(encoding="utf-8"))
    ]

    db = get_career_db()
    await db.upsert_catalog_jobs(all_jobs)

    store = get_vector_store()
    jobs_count = store.index_jobs(all_jobs)
    courses_count = store.index_courses(courses)
    rubrics_count = store.index_rubrics(rubrics)

    return {
        "jobs_indexed": jobs_count,
        "courses_indexed": courses_count,
        "rubrics_indexed": rubrics_count,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest Career Coach RAG datasets into Chroma.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--from-snapshot", action="store_true", help="Load frozen JSON snapshot.")
    mode.add_argument("--live", action="store_true", help="Fetch live public ATS endpoints.")
    args = parser.parse_args()

    summary = asyncio.run(run_ingestion(live=args.live))
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
