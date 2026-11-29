"""Isolated fixtures for Career Coach unit and API tests (zero network, deterministic)."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from core.settings import settings
from rag.vectorstore import CareerVectorStore, DeterministicHashEmbeddings
from service import app
from storage.career_db import CareerDB


@pytest.fixture
def isolated_career_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide isolated SQLite DB, isolated Chroma DB, and fake LLM mode."""
    db = CareerDB(db_path=tmp_path / "career_test.db")
    store = CareerVectorStore(
        persist_dir=tmp_path / "chroma_test",
        embeddings=DeterministicHashEmbeddings(),
    )

    monkeypatch.setattr(settings, "USE_FAKE_MODEL", True)
    monkeypatch.setattr(settings, "EMBEDDING_PROVIDER", "fake")
    monkeypatch.setattr("storage.career_db._db_singleton", db)
    monkeypatch.setattr("rag.vectorstore._store_singleton", store)
    monkeypatch.setattr("service.career_routes.get_career_db", lambda: db)
    monkeypatch.setattr("service.career_routes.get_vector_store", lambda: store)
    monkeypatch.setattr("service.service.get_career_db", lambda: db)
    monkeypatch.setattr("service.service.get_vector_store", lambda: store)
    monkeypatch.setattr("agents.career_coach.specialists.get_career_db", lambda: db)
    monkeypatch.setattr("agents.career_coach.specialists.get_vector_store", lambda: store)

    return db, store


@pytest.fixture
def career_client(isolated_career_env):
    with TestClient(app) as client:
        yield client
