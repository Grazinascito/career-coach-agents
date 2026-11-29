import os

import httpx
import pytest

from client import AgentClient


@pytest.mark.docker
def test_service_with_fake_model():
    """Test the Career Coach service, workspace API, and frontend container."""
    agent_url = os.getenv("AGENT_URL", "http://127.0.0.1:8080").rstrip("/")
    frontend_url = os.getenv("FRONTEND_URL", "http://127.0.0.1:3000").rstrip("/")

    health = httpx.get(f"{agent_url}/health", timeout=10.0)
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    workspace = httpx.get(f"{agent_url}/career/workspace/camila_rocha", timeout=10.0)
    assert workspace.status_code == 200
    data = workspace.json()
    assert len(data["rankedJobs"]) >= 1
    assert any(q["job"]["id"] == "job_prompt_injection_attack" for q in data["quarantinedJobs"])

    client = AgentClient(agent_url, agent="career-coach")
    response = client.invoke("Find remote Python roles matching my resume", model="fake")
    assert response.type == "ai"
    assert len(response.content) > 0

    frontend_resp = httpx.get(frontend_url, timeout=10.0)
    assert frontend_resp.status_code == 200
    assert "<html" in frontend_resp.text.lower()
