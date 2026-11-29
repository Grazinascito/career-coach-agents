"""Async public-ATS JSON collectors (Greenhouse, Lever, Ashby, Remotive) with zero HTML scraping."""

from __future__ import annotations

import json
import logging
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

import httpx

from ingestion.normalizer import (
    normalize_ashby_job,
    normalize_greenhouse_job,
    normalize_lever_job,
    normalize_remotive_job,
)
from schema.career import JobListing

logger = logging.getLogger(__name__)

_CANDIDATE_ROOT = Path(__file__).resolve().parents[2]
_PROJECT_ROOT = _CANDIDATE_ROOT if (_CANDIDATE_ROOT / "data").exists() else Path.cwd()
_DEFAULT_SOURCES_PATH = _PROJECT_ROOT / "data" / "sources.json"


class BaseIngestor(ABC):
    """Common interface so V2 sources (video transcripts, RSS, webhooks) plug in cleanly."""

    @abstractmethod
    async def fetch(self, client: httpx.AsyncClient) -> list[JobListing]:
        raise NotImplementedError


class GreenhouseCollector(BaseIngestor):
    def __init__(
        self, company: str, board_token: str, company_type: str | None = None
    ) -> None:
        self.company = company
        self.board_token = board_token
        self.company_type = company_type

    async def fetch(self, client: httpx.AsyncClient) -> list[JobListing]:
        url = f"https://boards-api.greenhouse.io/v1/boards/{self.board_token}/jobs?content=true"
        resp = await client.get(url)
        resp.raise_for_status()
        jobs = resp.json().get("jobs", [])
        return [
            normalize_greenhouse_job(item, company=self.company, company_type=self.company_type)
            for item in jobs[:25]
        ]


class LeverCollector(BaseIngestor):
    def __init__(self, company: str, slug: str, company_type: str | None = None) -> None:
        self.company = company
        self.slug = slug
        self.company_type = company_type

    async def fetch(self, client: httpx.AsyncClient) -> list[JobListing]:
        url = f"https://api.lever.co/v0/postings/{self.slug}?mode=json"
        resp = await client.get(url)
        resp.raise_for_status()
        jobs = resp.json()
        return [
            normalize_lever_job(item, company=self.company, company_type=self.company_type)
            for item in jobs[:25]
        ]


class AshbyCollector(BaseIngestor):
    def __init__(self, company: str, board_name: str, company_type: str | None = None) -> None:
        self.company = company
        self.board_name = board_name
        self.company_type = company_type

    async def fetch(self, client: httpx.AsyncClient) -> list[JobListing]:
        url = f"https://api.ashbyhq.com/posting-api/job-board/{self.board_name}"
        resp = await client.get(url)
        resp.raise_for_status()
        jobs = resp.json().get("jobs", [])
        return [
            normalize_ashby_job(item, company=self.company, company_type=self.company_type)
            for item in jobs[:25]
        ]


class RemotiveCollector(BaseIngestor):
    def __init__(self, category: str = "software-dev", limit: int = 20) -> None:
        self.category = category
        self.limit = limit

    async def fetch(self, client: httpx.AsyncClient) -> list[JobListing]:
        url = f"https://remotive.com/api/remote-jobs?category={self.category}&limit={self.limit}"
        resp = await client.get(url)
        resp.raise_for_status()
        jobs = resp.json().get("jobs", [])
        return [normalize_remotive_job(item) for item in jobs[: self.limit]]


async def collect_all_sources(sources_path: Path | None = None) -> list[JobListing]:
    """Fetch and normalize jobs from all configured public ATS endpoints."""
    path = sources_path or _DEFAULT_SOURCES_PATH
    config: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))

    collectors: list[BaseIngestor] = []
    for entry in config.get("greenhouse", []):
        collectors.append(
            GreenhouseCollector(
                company=entry["company"],
                board_token=entry["board_token"],
                company_type=entry.get("company_type"),
            )
        )
    for entry in config.get("lever", []):
        collectors.append(
            LeverCollector(
                company=entry["company"],
                slug=entry["slug"],
                company_type=entry.get("company_type"),
            )
        )
    for entry in config.get("ashby", []):
        collectors.append(
            AshbyCollector(
                company=entry["company"],
                board_name=entry["board_name"],
                company_type=entry.get("company_type"),
            )
        )
    if remotive_cfg := config.get("remotive"):
        collectors.append(
            RemotiveCollector(
                category=remotive_cfg.get("category", "software-dev"),
                limit=int(remotive_cfg.get("limit", 20)),
            )
        )

    collected: list[JobListing] = []
    async with httpx.AsyncClient(timeout=15.0) as client:
        for collector in collectors:
            try:
                batch = await collector.fetch(client)
                collected.extend(batch)
            except Exception as exc:
                logger.warning(
                    "Collector %s failed cleanly: %s", collector.__class__.__name__, exc
                )
    return collected
