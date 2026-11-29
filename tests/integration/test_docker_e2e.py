import pytest

from client import AgentClient


@pytest.mark.docker
def test_service_with_fake_model():
    """Test the Career Coach service using the fake model inside Docker."""
    client = AgentClient("http://0.0.0.0", agent="career-coach")
    response = client.invoke("Find remote Python roles matching my resume", model="fake")
    assert response.type == "ai"
    assert len(response.content) > 0
