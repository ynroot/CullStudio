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


def test_health_closed_without_configured_token(monkeypatch):
    # Fail closed: no token configured and no explicit dev opt-in.
    monkeypatch.delenv("CULLSTUDIO_DEV_NO_AUTH", raising=False)
    with _client(monkeypatch, None) as client:
        assert client.get("/api/health").status_code == 401


def test_health_open_with_explicit_dev_no_auth(monkeypatch):
    monkeypatch.setenv("CULLSTUDIO_DEV_NO_AUTH", "1")
    with _client(monkeypatch, None) as client:
        assert client.get("/api/health").status_code == 200


def test_docs_and_openapi_disabled(monkeypatch):
    monkeypatch.setenv("CULLSTUDIO_DEV_NO_AUTH", "1")
    with _client(monkeypatch, None) as client:
        assert client.get("/docs").status_code == 404
        assert client.get("/openapi.json").status_code == 404


def test_cors_does_not_allow_arbitrary_origins(monkeypatch):
    monkeypatch.setenv("CULLSTUDIO_DEV_NO_AUTH", "1")
    with _client(monkeypatch, None) as client:
        res = client.get("/api/health", headers={"Origin": "https://evil.example"})
        assert res.headers.get("access-control-allow-origin") != "*"
        assert res.headers.get("access-control-allow-origin") != "https://evil.example"
