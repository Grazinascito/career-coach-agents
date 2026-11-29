"""Multi-collection Chroma vector store with hybrid metadata filtering and local embeddings."""

from __future__ import annotations

import hashlib
import json
import logging
import math
from pathlib import Path
from typing import Any, Literal

from langchain_chroma import Chroma
from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings

from core.settings import settings
from schema.career import (
    HardConstraints,
    InterviewQuestion,
    JobListing,
    LearnedRule,
    RankedJobResult,
    StudyGapTrack,
    StudyResource,
)
from storage.career_db import rank_jobs_with_guardrails

logger = logging.getLogger(__name__)

_CANDIDATE_ROOT = Path(__file__).resolve().parents[2]
_PROJECT_ROOT = _CANDIDATE_ROOT if (_CANDIDATE_ROOT / "data").exists() else Path.cwd()
_SNAPSHOT_PATH = _PROJECT_ROOT / "data" / "snapshots" / "jobs_snapshot.json"
_COURSES_PATH = _PROJECT_ROOT / "data" / "catalog" / "verified_courses.json"
_RUBRICS_PATH = _PROJECT_ROOT / "data" / "rubrics" / "interview_rubrics.json"

_store_singleton: CareerVectorStore | None = None


class DeterministicHashEmbeddings(Embeddings):
    """Zero-network 64-dim bag-of-trigrams embedding function for tests and offline fallback."""

    def __init__(self, dim: int = 64) -> None:
        self.dim = dim

    def _embed(self, text: str) -> list[float]:
        vec = [0.0] * self.dim
        clean = text.lower().strip()
        if not clean:
            return vec
        tokens = clean.split()
        grams = tokens + [clean[i : i + 3] for i in range(max(1, len(clean) - 2))]
        for gram in grams:
            digest = hashlib.blake2b(gram.encode("utf-8"), digest_size=4).digest()
            idx = int.from_bytes(digest, "little") % self.dim
            vec[idx] += 1.0
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._embed(t) for t in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._embed(text)


class ChromaDefaultEmbeddingsAdapter(Embeddings):
    """Adapts Chroma's local ONNX all-MiniLM-L6-v2 DefaultEmbeddingFunction to LangChain."""

    def __init__(self) -> None:
        from chromadb.utils.embedding_functions import DefaultEmbeddingFunction

        self._fn = DefaultEmbeddingFunction()

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        vectors = self._fn(texts)
        return [[float(x) for x in v] for v in vectors]

    def embed_query(self, text: str) -> list[float]:
        vectors = self._fn([text])
        return [float(x) for x in vectors[0]]


def build_embeddings() -> Embeddings:
    if settings.EMBEDDING_PROVIDER == "fake":
        return DeterministicHashEmbeddings()
    if settings.EMBEDDING_PROVIDER == "openai" and settings.OPENAI_API_KEY:
        from langchain_openai import OpenAIEmbeddings

        return OpenAIEmbeddings()
    try:
        return ChromaDefaultEmbeddingsAdapter()
    except Exception as exc:
        logger.warning("Falling back to DeterministicHashEmbeddings: %s", exc)
        return DeterministicHashEmbeddings()


class CareerVectorStore:
    """Manages three isolated Chroma collections: jobs, courses, and rubrics."""

    def __init__(
        self,
        persist_dir: str | Path | None = None,
        embeddings: Embeddings | None = None,
    ) -> None:
        raw_dir = Path(persist_dir or settings.CHROMA_PERSIST_DIR)
        if not raw_dir.is_absolute():
            raw_dir = _PROJECT_ROOT / raw_dir
        self.persist_dir = raw_dir
        self.persist_dir.mkdir(parents=True, exist_ok=True)
        self.embeddings = embeddings or build_embeddings()

        self.jobs_store = Chroma(
            collection_name="jobs",
            embedding_function=self.embeddings,
            persist_directory=str(self.persist_dir),
        )
        self.courses_store = Chroma(
            collection_name="courses",
            embedding_function=self.embeddings,
            persist_directory=str(self.persist_dir),
        )
        self.rubrics_store = Chroma(
            collection_name="rubrics",
            embedding_function=self.embeddings,
            persist_directory=str(self.persist_dir),
        )

    def ensure_seeded(self) -> None:
        if self.jobs_store._collection.count() == 0 and _SNAPSHOT_PATH.exists():
            jobs = [
                JobListing.model_validate(item)
                for item in json.loads(_SNAPSHOT_PATH.read_text(encoding="utf-8"))
            ]
            self.index_jobs(jobs)
        if self.courses_store._collection.count() == 0 and _COURSES_PATH.exists():
            courses = [
                StudyResource.model_validate(item)
                for item in json.loads(_COURSES_PATH.read_text(encoding="utf-8"))
            ]
            self.index_courses(courses)
        if self.rubrics_store._collection.count() == 0 and _RUBRICS_PATH.exists():
            rubrics = [
                InterviewQuestion.model_validate(item)
                for item in json.loads(_RUBRICS_PATH.read_text(encoding="utf-8"))
            ]
            self.index_rubrics(rubrics)

    def index_jobs(self, jobs: list[JobListing]) -> int:
        if not jobs:
            return 0
        docs = [
            Document(
                page_content=(
                    f"{job.title} at {job.company} ({job.company_type}). "
                    f"Work model: {job.work_model}. Seniority: {job.seniority}. "
                    f"Stack: {', '.join(job.stack)}. {job.description}"
                ),
                metadata={
                    "job_id": job.id,
                    "title": job.title,
                    "company": job.company,
                    "work_model": job.work_model,
                    "seniority": job.seniority,
                    "salary_min_usd": job.salary_min_usd,
                    "prompt_injection_flagged": job.prompt_injection_flagged,
                    "job_json": job.model_dump_json(by_alias=True),
                },
            )
            for job in jobs
        ]
        self.jobs_store.add_documents(docs, ids=[job.id for job in jobs])
        return len(jobs)

    def index_courses(self, courses: list[StudyResource]) -> int:
        if not courses:
            return 0
        docs = [
            Document(
                page_content=f"{c.skill}: {c.title}. {c.provider}. {c.summary}",
                metadata={
                    "resource_id": c.id,
                    "skill": c.skill,
                    "url": c.url,
                    "resource_json": c.model_dump_json(by_alias=True),
                },
            )
            for c in courses
        ]
        self.courses_store.add_documents(docs, ids=[c.id for c in courses])
        return len(courses)

    def index_rubrics(self, rubrics: list[InterviewQuestion]) -> int:
        if not rubrics:
            return 0
        docs = [
            Document(
                page_content=(
                    f"{r.role_track} ({r.mode}): {r.question} "
                    f"Criteria: {', '.join(c.name for c in r.criteria)}"
                ),
                metadata={
                    "question_id": r.id,
                    "mode": r.mode,
                    "role_track": r.role_track,
                    "rubric_json": r.model_dump_json(by_alias=True),
                },
            )
            for r in rubrics
        ]
        self.rubrics_store.add_documents(docs, ids=[r.id for r in rubrics])
        return len(rubrics)

    def search_jobs(
        self,
        query: str,
        constraints: HardConstraints,
        learned_rules: list[LearnedRule],
        hidden_job_ids: list[str],
        user_id: str,
        limit: int = 8,
    ) -> list[RankedJobResult]:
        """Hybrid search combining Chroma metadata filtering + semantic similarity + guardrails."""
        self.ensure_seeded()
        filters: list[dict[str, Any]] = [{"prompt_injection_flagged": False}]
        if constraints.work_model != "Any":
            filters.append({"work_model": constraints.work_model})
        if constraints.seniority != "Any":
            filters.append({"seniority": constraints.seniority})

        where: dict[str, Any] = filters[0] if len(filters) == 1 else {"$and": filters}
        total_count = self.jobs_store._collection.count()
        k = max(1, min(total_count, max(limit * 3, 15)))
        docs = self.jobs_store.similarity_search(query or "Python AI engineer", k=k, filter=where)
        candidates = [JobListing.model_validate_json(d.metadata["job_json"]) for d in docs]

        ranked, _, _ = rank_jobs_with_guardrails(
            jobs=candidates,
            constraints=constraints,
            learned_rules=learned_rules,
            hidden_job_ids=hidden_job_ids,
            user_id=user_id,
        )
        return ranked[:limit]

    def search_courses(self, gaps: list[str], k: int = 4) -> list[StudyGapTrack]:
        """Retrieve verified course links from Chroma metadata; never fabricate missing links."""
        self.ensure_seeded()
        unique_gaps = list(dict.fromkeys(g.strip() for g in gaps if g.strip()))
        tracks: list[StudyGapTrack] = []
        total_courses = self.courses_store._collection.count()

        for idx, gap in enumerate(unique_gaps):
            matched_resources: list[StudyResource] = []
            if total_courses > 0:
                docs = self.courses_store.similarity_search(
                    gap, k=min(total_courses, max(k, 4))
                )
                gap_lower = gap.lower()
                for doc in docs:
                    res = StudyResource.model_validate_json(doc.metadata["resource_json"])
                    skill_lower = res.skill.lower()
                    if (
                        skill_lower == gap_lower
                        or gap_lower in skill_lower
                        or skill_lower in gap_lower
                    ):
                        matched_resources.append(res)

            if not matched_resources:
                tracks.append(
                    StudyGapTrack(
                        gap=gap,
                        priority="High" if idx == 0 else "Medium",
                        resources=[],
                        uncataloged_notice=(
                            f'No verified material is in our catalog for "{gap}" yet. '
                            "We never generate unverified links."
                        ),
                    )
                )
            else:
                tracks.append(
                    StudyGapTrack(
                        gap=gap,
                        priority="High" if idx < 2 else "Medium",
                        resources=matched_resources[:3],
                    )
                )
        return tracks

    def search_rubrics(
        self, role_query: str, mode: Literal["Technical", "Behavioral"] = "Technical"
    ) -> InterviewQuestion:
        self.ensure_seeded()
        total = self.rubrics_store._collection.count()
        if total > 0:
            docs = self.rubrics_store.similarity_search(
                role_query or mode, k=1, filter={"mode": mode}
            )
            if docs:
                return InterviewQuestion.model_validate_json(docs[0].metadata["rubric_json"])

        rubrics = [
            InterviewQuestion.model_validate(item)
            for item in json.loads(_RUBRICS_PATH.read_text(encoding="utf-8"))
        ]
        for r in rubrics:
            if r.mode == mode:
                return r
        return rubrics[0]

    def list_all_rubrics(self) -> list[InterviewQuestion]:
        if _RUBRICS_PATH.exists():
            return [
                InterviewQuestion.model_validate(item)
                for item in json.loads(_RUBRICS_PATH.read_text(encoding="utf-8"))
            ]
        return []


def get_vector_store() -> CareerVectorStore:
    global _store_singleton
    if _store_singleton is None:
        _store_singleton = CareerVectorStore()
    return _store_singleton
