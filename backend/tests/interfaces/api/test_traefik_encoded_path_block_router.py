import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.interfaces.api.v1.routers import traefik as traefik_router


class StubTraefikClient:
    async def get_encoded_path_blocks(self):
        return {
            "available": True,
            "blocked_request_count": 12,
        }


@pytest.mark.asyncio
async def test_encoded_path_block_route_merges_alert_monitor_status(monkeypatch):
    async def fake_read_status(repo):
        assert repo is not None
        return {
            "alert_monitoring_enabled": True,
            "alert_active": True,
            "alert_window_minutes": 15,
            "alert_threshold": 20,
            "recent_blocked_request_count": 25,
        }

    monkeypatch.setattr(
        traefik_router,
        "read_encoded_path_block_monitor_status",
        fake_read_status,
    )

    result = await traefik_router.get_traefik_encoded_path_blocks(
        traefik_client=StubTraefikClient(),
        db=object(),
        _={"username": "admin"},
    )

    assert result["blocked_request_count"] == 12
    assert result["alert_active"] is True
    assert result["recent_blocked_request_count"] == 25


@pytest.mark.asyncio
@pytest.mark.parametrize("include_counts", [True, False])
async def test_encoded_path_block_http_response_preserves_pattern_counts(monkeypatch, include_counts):
    class FullStubTraefikClient:
        async def get_encoded_path_blocks(self):
            payload = {
                "available": True,
                "collection_available": True,
                "message": "fixture",
                "checked_at": "2026-12-06T10:00:00Z",
                "window_hours": 24,
                "sample_coverage_percent": 100,
                "tail_lines": 2000,
                "observed_log_lines": 13,
                "blocked_request_count": 13,
                "private_path": "must-not-leak",
            }
            if include_counts:
                payload.update(
                    request_methods=[{"value": "GET", "request_count": 13}],
                    encoded_patterns=[{"value": "%25", "request_count": 13}],
                )
            return payload

    async def fake_read_status(_repo):
        return {"alert_active": False, "recent_blocked_request_count": 0}

    monkeypatch.setattr(traefik_router, "read_encoded_path_block_monitor_status", fake_read_status)
    app = FastAPI()
    app.include_router(traefik_router.router, prefix="/api/v1/traefik")
    app.dependency_overrides[traefik_router.get_traefik_client] = FullStubTraefikClient
    app.dependency_overrides[traefik_router.get_db] = lambda: object()
    app.dependency_overrides[traefik_router.get_current_user] = lambda: {"username": "viewer"}
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get("/api/v1/traefik/encoded-path-blocks")

    assert response.status_code == 200
    result = response.json()
    assert result["request_methods"] == ([{"value": "GET", "request_count": 13}] if include_counts else [])
    assert result["encoded_patterns"] == ([{"value": "%25", "request_count": 13}] if include_counts else [])
    assert result["blocked_request_count"] == 13
    assert result["recent_blocked_request_count"] == 0
    assert result["alert_active"] is False
    assert "private_path" not in result
