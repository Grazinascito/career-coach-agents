"""Tests for PDF/DOCX/TXT resume parsing and anti-fabrication ATS checks (US-004)."""

from __future__ import annotations

import io
import zipfile

import pytest

from ats.checker import run_ats_diagnosis
from ats.parser import extract_resume_text
from schema.career import JobListing


def _build_minimal_docx_bytes(paragraph_text: str) -> bytes:
    buf = io.BytesIO()
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )
    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body><w:p><w:r><w:t>{paragraph_text}</w:t></w:r></w:p></w:body>"
        "</w:document>"
    )
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", doc_xml)
    return buf.getvalue()


def test_extract_docx_resume_text() -> None:
    sample = (
        "SUMMARY\nBackend Engineer with Python and FastAPI.\n"
        "EXPERIENCE\nBuilt API serving 420 req/min.\n"
        "SKILLS\nPython, FastAPI, Docker\n"
        "EDUCATION\nB.S. Computer Science"
    )
    docx_bytes = _build_minimal_docx_bytes(sample)
    parsed = extract_resume_text("resume.docx", docx_bytes)
    assert parsed.is_supported_format is True
    assert parsed.is_readable is True
    assert parsed.sections_found == 4
    assert "FastAPI" in parsed.text


@pytest.mark.asyncio
async def test_ats_checker_blocks_fabrication_and_masks_pii() -> None:
    resume_text = (
        "CAMILA ROCHA\n"
        "CPF: 123.456.789-00 | Phone: +55 (11) 98765-4321 | Email: camila@example.com\n"
        "SUMMARY\nPython backend engineer.\n"
        "EXPERIENCE\nDesigned and launched a Customer Triage Pipeline in Python using FastAPI, cutting latency by 38%.\n"
        "SKILLS\nPython, FastAPI, PostgreSQL\n"
        "EDUCATION\nB.S. Computer Science"
    )
    target_job = JobListing(
        id="job_test_ats",
        title="Applied AI Engineer",
        company="TestCorp",
        original_url="https://example.com/job",
        stack=["Python", "FastAPI", "Kubernetes", "LangGraph"],
        mandatory_keywords=["Python", "FastAPI", "Kubernetes", "LangGraph"],
        description="Needs Python, FastAPI, Kubernetes, and LangGraph.",
    )

    report = await run_ats_diagnosis(
        resume_file_name="camila.pdf",
        resume_text=resume_text,
        target_job=target_job,
        use_llm=False,
    )

    assert report.matched_terms == ["Python", "FastAPI"]
    assert report.missing_gaps == ["Kubernetes", "LangGraph"]
    assert {b.requirement for b in report.blocked_fabrications} == {"Kubernetes", "LangGraph"}
    assert all(
        s.target_requirement in {"Python", "FastAPI"} for s in report.honest_suggestions
    )
    assert "123.456.789-00" not in report.pii_masking.masked_text
    assert "camila@example.com" not in report.pii_masking.masked_text
