"""Multi-source job ingestion collectors and schema normalizers."""

from ingestion.collectors import (
    AshbyCollector,
    BaseIngestor,
    GreenhouseCollector,
    LeverCollector,
    RemotiveCollector,
    collect_all_sources,
)
from ingestion.normalizer import (
    extract_keywords_from_text,
    normalize_ashby_job,
    normalize_external_text,
    normalize_greenhouse_job,
    normalize_lever_job,
    normalize_remotive_job,
)

__all__ = [
    "AshbyCollector",
    "BaseIngestor",
    "GreenhouseCollector",
    "LeverCollector",
    "RemotiveCollector",
    "collect_all_sources",
    "extract_keywords_from_text",
    "normalize_ashby_job",
    "normalize_external_text",
    "normalize_greenhouse_job",
    "normalize_lever_job",
    "normalize_remotive_job",
]
