"""End-to-end API & LangGraph workflow tests for Career Coach endpoints."""

from __future__ import annotations

import json


def test_career_workspace_and_constraints_flow(career_client) -> None:
    resp = career_client.get("/career/workspace/camila_rocha")
    assert resp.status_code == 200
    data = resp.json()

    assert data["profile"]["userId"] == "camila_rocha"
    assert len(data["rankedJobs"]) >= 1
    assert any(q["job"]["id"] == "job_prompt_injection_attack" for q in data["quarantinedJobs"])

    # Update constraints to Any workModel and confirm contradictory/hybrid role surfaces
    updated_constraints = {**data["profile"]["constraints"], "workModel": "Any"}
    put_resp = career_client.put(
        "/career/profile/camila_rocha/constraints", json=updated_constraints
    )
    assert put_resp.status_code == 200
    ranked_ids = {item["job"]["id"] for item in put_resp.json()["rankedJobs"]}
    assert "job_contradictory_remote" in ranked_ids


def test_career_kanban_external_job_and_rejection_memory(career_client) -> None:
    ext_resp = career_client.post(
        "/career/jobs/camila_rocha/external",
        json={
            "rawText": "Senior AI Engineer — ExternalAI\nRemote. Python, FastAPI, LangGraph.",
            "stage": "saved",
        },
    )
    assert ext_resp.status_code == 200
    ext_job_id = ext_resp.json()["job"]["id"]

    stage_resp = career_client.patch(
        f"/career/jobs/camila_rocha/{ext_job_id}/stage",
        json={"stage": "in_progress"},
    )
    assert stage_resp.status_code == 200

    # Reject a consulting role with explicit reason -> creates memory rule
    reject_resp = career_client.post(
        "/career/jobs/camila_rocha/job_vertex_consulting/reject",
        json={"reasonId": "company_type"},
    )
    assert reject_resp.status_code == 200
    assert reject_resp.json()["promotedRule"]["attributeValue"] == "Consulting"

    rule_id = reject_resp.json()["promotedRule"]["id"]
    del_resp = career_client.delete(f"/career/memory/camila_rocha/{rule_id}")
    assert del_resp.status_code == 200


def test_career_ats_multipart_and_coach_specialists(career_client) -> None:
    resume_txt = (
        b"CAMILA ROCHA\nCPF: 123.456.789-00\n"
        b"SUMMARY\nPython and FastAPI engineer.\n"
        b"EXPERIENCE\nBuilt RAG triage pipeline cutting latency by 38%.\n"
        b"SKILLS\nPython, FastAPI, RAG\nEDUCATION\nB.S. CS"
    )
    ats_resp = career_client.post(
        "/career/ats/check",
        data={"user_id": "camila_rocha", "target_job_id": "job_linear_ai"},
        files={"file": ("camila.txt", resume_txt, "text/plain")},
    )
    assert ats_resp.status_code == 200
    ats_data = ats_resp.json()
    assert "LangGraph" in ats_data["missingGaps"]
    assert "[CPF_MASKED]" in ats_data["piiMasking"]["maskedText"]

    # Study Guide specialist via /career/coach/message
    study_resp = career_client.post(
        "/career/coach/message",
        json={
            "userId": "camila_rocha",
            "threadId": "test-thread-study",
            "message": "Build a study plan for my gaps",
            "selectedJobId": "job_qdrant_cloud",
            "extraGaps": ["Proprietary VectorDSL"],
        },
    )
    assert study_resp.status_code == 200
    study_msg = study_resp.json()
    assert study_msg["agentId"] == "gaps-guide"
    assert study_msg["payload"]["kind"] == "study-plan"
    tracks = study_msg["payload"]["tracks"]
    assert any(t["gap"] == "Proprietary VectorDSL" and t["uncatalogedNotice"] for t in tracks)

    # Interview prompt + answer grading
    prompt_resp = career_client.post(
        "/career/coach/message",
        json={
            "userId": "camila_rocha",
            "threadId": "test-thread-int",
            "message": "Ask me a technical interview question",
            "selectedJobId": "job_linear_ai",
        },
    )
    assert prompt_resp.status_code == 200
    q_id = prompt_resp.json()["payload"]["question"]["id"]

    eval_resp = career_client.post(
        "/career/coach/message",
        json={
            "userId": "camila_rocha",
            "threadId": "test-thread-int",
            "message": "At Veloce Commerce we built a pgvector retrieval pipeline with eval snapshots and untrusted text isolation reducing triage by 38%.",
            "selectedJobId": "job_linear_ai",
            "activeQuestionId": q_id,
        },
    )
    assert eval_resp.status_code == 200
    assert eval_resp.json()["payload"]["kind"] == "interview-feedback"
    assert len(eval_resp.json()["payload"]["evaluation"]["metCriteria"]) >= 3

    # Cover letter + telemetry summary check
    cl_resp = career_client.post(
        "/career/coach/message",
        json={
            "userId": "camila_rocha",
            "threadId": "test-thread-cl",
            "message": "Draft a cover letter for Linearity Labs",
            "selectedJobId": "job_linear_ai",
        },
    )
    assert cl_resp.status_code == 200
    cl_payload = cl_resp.json()["payload"]
    assert cl_payload["kind"] == "cover-letter"
    assert "123.456.789-00" not in json.dumps(cl_payload["draft"]["maskedLogPreview"])

    tel_resp = career_client.get("/career/telemetry/summary?user_id=camila_rocha")
    assert tel_resp.status_code == 200
    assert tel_resp.json()["totalRuns"] >= 4
