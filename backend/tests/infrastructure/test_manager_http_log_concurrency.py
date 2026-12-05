import asyncio
from concurrent.futures import ThreadPoolExecutor
import os
import threading

import pytest

from app.infrastructure.docker import manager_http_log_reader as reader


@pytest.mark.asyncio
@pytest.mark.parametrize("stage", ["read", "aggregate"])
@pytest.mark.parametrize(
    "operation,kwargs,builder",
    [
        ("read_manager_http_error_summary", {"docker_enabled": False, "window_hours": 24},
         "build_manager_http_error_summary"),
        ("read_manager_http_error_counts", {"docker_enabled": False, "window_minutes": 60},
         "count_manager_http_errors"),
        ("read_manager_http_error_preview", {"docker_enabled": False, "window_minutes": 60},
         "build_manager_http_error_preview"),
        ("read_manager_settings_history_latency", {}, "build_settings_history_latency_summary"),
    ],
)
async def test_log_work_keeps_unrelated_coroutines_responsive(
    monkeypatch, stage, operation, kwargs, builder,
):
    event_loop_thread = threading.get_ident()
    started = threading.Event()
    release = threading.Event()

    def check_worker(phase):
        assert threading.get_ident() != event_loop_thread, f"{phase} blocks the event loop"
        if stage == phase:
            started.set()
            assert release.wait(2), "unrelated request could not resume"

    def read_logs(_path):
        check_worker("read")
        return "fixture"

    def aggregate(log_text, **_kwargs):
        assert log_text == "fixture"
        check_worker("aggregate")
        return {}

    def history():
        assert threading.get_ident() != event_loop_thread
        return []

    async def traefik_logs(**_kwargs):
        return None

    monkeypatch.setattr(reader, "get_manager_http_request_log_status", lambda _path: {})
    monkeypatch.setattr(reader, "read_manager_http_request_logs", read_logs)
    monkeypatch.setattr(reader, "read_manager_deployment_history", history)
    monkeypatch.setattr(reader, "_read_traefik_access_logs", traefik_logs)
    monkeypatch.setattr(reader, builder, aggregate)
    executor = ThreadPoolExecutor(max_workers=1)
    monkeypatch.setattr(reader, "_log_executor", executor)
    task = asyncio.create_task(getattr(reader, operation)(**kwargs))
    try:
        assert await asyncio.to_thread(started.wait, 1), "log worker did not start"
        assert not task.done()
        # A normal request can finish while the log worker is still occupied.
        assert await asyncio.wait_for(asyncio.sleep(0, result="response"), 0.5) == "response"
    finally:
        release.set()
        try:
            await task
        finally:
            executor.shutdown()


def process_identity_summary():
    return {"pid": os.getpid()}


@pytest.mark.asyncio
async def test_cpu_aggregation_runs_in_a_separate_process():
    result = await reader._aggregate_logs(process_identity_summary)
    assert result["pid"] != os.getpid()
