from __future__ import annotations

from fastapi.testclient import TestClient


def _client(monkeypatch, token: str | None):
    if token is None:
        monkeypatch.delenv("CULLSTUDIO_API_TOKEN", raising=False)
    else:
        monkeypatch.setenv("CULLSTUDIO_API_TOKEN", token)
    monkeypatch.setenv("CULLSTUDIO_OFFLINE", "1")
    from app.main import app

    return TestClient(app)


def test_health_requires_token_when_configured(monkeypatch):
    with _client(monkeypatch, "secret-token") as client:
        assert client.get("/api/health").status_code == 401
        assert client.get(
            "/api/health", headers={"X-CullStudio-Token": "wrong"}
        ).status_code == 401
        assert client.get(
            "/api/health", headers={"X-CullStudio-Token": "secret-token"}
        ).status_code == 200


def test_health_open_without_configured_token(monkeypatch):
    # Manual dev backend: no token configured, no token required.
    with _client(monkeypatch, None) as client:
        assert client.get("/api/health").status_code == 200


def test_cors_does_not_allow_arbitrary_origins(monkeypatch):
    with _client(monkeypatch, None) as client:
        res = client.get("/api/health", headers={"Origin": "https://evil.example"})
        assert res.headers.get("access-control-allow-origin") != "*"
        assert res.headers.get("access-control-allow-origin") != "https://evil.example"
