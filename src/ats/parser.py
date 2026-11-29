"""Extract text and structural health diagnostics from PDF, DOCX, and TXT resumes."""

from __future__ import annotations

import io
import os
import re
import tempfile
from dataclasses import dataclass

import docx2txt
from pypdf import PdfReader


@dataclass
class ParsedResume:
    filename: str
    text: str
    is_supported_format: bool
    is_readable: bool
    has_summary: bool
    has_experience: bool
    has_skills: bool
    has_education: bool
    has_metrics: bool
    sections_found: int
    sections_total: int = 4


def _decode_docx_bytes(content: bytes) -> str:
    tmp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".docx", delete=False) as tmp:
            tmp.write(content)
            tmp_path = tmp.name
        return docx2txt.process(tmp_path) or ""
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)


def extract_resume_text(filename: str, content: bytes) -> ParsedResume:
    """Parse PDF, DOCX, or TXT bytes into text and deterministic ATS structure checks."""
    lower_name = filename.lower()
    is_supported = lower_name.endswith((".pdf", ".docx", ".txt"))
    text = ""

    if lower_name.endswith(".pdf"):
        reader = PdfReader(io.BytesIO(content))
        pages = [page.extract_text() or "" for page in reader.pages]
        text = "\n".join(pages).strip()
    elif lower_name.endswith(".docx"):
        text = _decode_docx_bytes(content).strip()
    elif lower_name.endswith(".txt"):
        text = content.decode("utf-8", errors="ignore").strip()

    return analyze_resume_structure(filename=filename, text=text, is_supported=is_supported)


def analyze_resume_structure(
    filename: str, text: str, is_supported: bool | None = None
) -> ParsedResume:
    if is_supported is None:
        is_supported = filename.lower().endswith((".pdf", ".docx", ".txt"))

    has_summary = bool(re.search(r"\b(summary|profile|resumo)\b", text, re.IGNORECASE))
    has_experience = bool(
        re.search(r"\b(experience|experi[eê]ncia|work history)\b", text, re.IGNORECASE)
    )
    has_skills = bool(
        re.search(r"\b(skills|habilidades|tecnologias|technologies)\b", text, re.IGNORECASE)
    )
    has_education = bool(
        re.search(r"\b(education|forma[cç][aã]o|academic)\b", text, re.IGNORECASE)
    )
    has_metrics = bool(re.search(r"\d+%|\d+[kKmM]\b|\d+\s*req/min|\d+\s*ms\b", text))
    sections_found = sum([has_summary, has_experience, has_skills, has_education])

    non_empty_lines = [line for line in text.splitlines() if line.strip()]
    avg_line_len = sum(len(line) for line in non_empty_lines) / max(1, len(non_empty_lines))
    is_readable = len(text.strip()) >= 40 and avg_line_len >= 6

    return ParsedResume(
        filename=filename,
        text=text,
        is_supported_format=is_supported,
        is_readable=is_readable,
        has_summary=has_summary,
        has_experience=has_experience,
        has_skills=has_skills,
        has_education=has_education,
        has_metrics=has_metrics,
        sections_found=sections_found,
    )
