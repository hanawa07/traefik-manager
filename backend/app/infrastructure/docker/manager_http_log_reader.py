import asyncio
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta, timezone
from functools import partial
from multiprocessing import get_context
from typing import Callable

from app.core.config import settings
from app.core.manager_http_request_log import (
    get_manager_http_request_log_status,
    manager_http_request_logs_available,
    read_manager_http_request_logs,
)
from app.infrastructure.docker.logs import read_docker_container_logs_text
from app.infrastructure.docker.manager_http_errors import (
    MANAGER_HTTP_ERROR_WINDOW_HOURS,
    build_manager_http_error_summary,
    count_manager_http_errors,
)
from app.infrastructure.docker.manager_http_error_preview import (
    build_manager_http_error_preview,
)
from app.infrastructure.docker.manager_http_latency import (
    SETTINGS_HISTORY_LATENCY_WINDOW_MINUTES,
    build_settings_history_latency_summary,
)
from app.infrastructure.manager_deployment_history import (
    read_manager_deployment_history,
)


MANAGER_TRAEFIK_ACCESS_LOG_CACHE_SECONDS = 300

# CPU parsing in a thread still competes with SQLite callbacks for the GIL.
_log_executor = ProcessPoolExecutor(max_workers=1, mp_context=get_context("spawn"))


async def _aggregate_logs(
    builder: Callable[..., dict[str, object]], *args: object, **kwargs: object,
) -> dict[str, object]:
    return await asyncio.get_running_loop().run_in_executor(
        _log_executor, partial(builder, *args, **kwargs),
    )


class ManagerTraefikAccessLogReader:
    """Share one recent Traefik sample across dashboard refreshes."""

    def __init__(self, cache_seconds: int = MANAGER_TRAEFIK_ACCESS_LOG_CACHE_SECONDS):
        self._cache_seconds = max(1, cache_seconds)
        self._cached_at: datetime | None = None
        self._cached_text: str | None = None
        self._lock = asyncio.Lock()

    async def read(
        self,
        *,
        docker_enabled: bool,
        now: datetime | None = None,
    ) -> str | None:
        if not docker_enabled:
            return None
        current = now or datetime.now(timezone.utc)
        if self._is_fresh(current):
            return self._cached_text

        async with self._lock:
            current = now or datetime.now(timezone.utc)
            if self._is_fresh(current):
                return self._cached_text
            log_text = await read_docker_container_logs_text(
                container_name=settings.TRAEFIK_DOCKER_CONTAINER_NAME,
                tail_lines=settings.TRAEFIK_LOG_TAIL_LINES,
                since=int(
                    (
                        current
                        - timedelta(hours=MANAGER_HTTP_ERROR_WINDOW_HOURS)
                    ).timestamp()
                ),
            )
            if log_text is not None:
                self._cached_at = current
                self._cached_text = log_text
            return log_text

    def _is_fresh(self, now: datetime) -> bool:
        if self._cached_at is None or self._cached_text is None:
            return False
        return (now - self._cached_at).total_seconds() < self._cache_seconds


_manager_traefik_access_log_reader = ManagerTraefikAccessLogReader()


async def read_manager_http_error_summary(
    *,
    docker_enabled: bool,
    window_hours: int,
    path_filter: str | None = None,
) -> dict[str, object]:
    checked_at = datetime.now(timezone.utc)
    since = int((checked_at - timedelta(hours=window_hours)).timestamp())
    (log_text, log_storage), traefik_log_text = await asyncio.gather(
        _read_request_logs(
            docker_enabled=docker_enabled,
            since=since,
        ),
        _read_traefik_access_logs(
            docker_enabled=docker_enabled,
            checked_at=checked_at,
        ),
    )
    deployment_history = await asyncio.to_thread(read_manager_deployment_history)
    summary = await _aggregate_logs(
        build_manager_http_error_summary,
        log_text,
        checked_at=checked_at,
        client_cancellation_log_text=traefik_log_text,
        deployment_history=deployment_history,
        window_hours=window_hours,
        path_filter=path_filter,
    )
    summary["log_storage"] = log_storage
    return summary


async def _read_traefik_access_logs(
    *,
    docker_enabled: bool,
    checked_at: datetime,
) -> str | None:
    return await _manager_traefik_access_log_reader.read(
        docker_enabled=docker_enabled,
        now=checked_at,
    )


async def read_manager_http_error_counts(
    *,
    docker_enabled: bool,
    window_minutes: int,
    checked_at: datetime | None = None,
    excluded_paths: tuple[str, ...] = (),
) -> dict[str, object]:
    current = checked_at or datetime.now(timezone.utc)
    log_text, _ = await _read_request_logs(
        docker_enabled=docker_enabled,
        since=int((current - timedelta(minutes=window_minutes)).timestamp()),
    )
    return await _aggregate_logs(
        count_manager_http_errors,
        log_text,
        checked_at=current,
        window_minutes=window_minutes,
        excluded_paths=excluded_paths,
    )


async def read_manager_http_error_preview(
    *,
    docker_enabled: bool,
    window_minutes: int,
    excluded_paths: tuple[str, ...] = (),
    checked_at: datetime | None = None,
) -> dict[str, object]:
    current = checked_at or datetime.now(timezone.utc)
    log_text, _ = await _read_request_logs(
        docker_enabled=docker_enabled,
        since=int((current - timedelta(hours=MANAGER_HTTP_ERROR_WINDOW_HOURS)).timestamp()),
    )
    return await _aggregate_logs(
        build_manager_http_error_preview,
        log_text,
        checked_at=current,
        window_minutes=window_minutes,
        excluded_paths=excluded_paths,
    )


async def read_manager_http_log_storage(*, docker_enabled: bool) -> dict[str, object]:
    status = get_manager_http_request_log_status(settings.TRAEFIK_MANAGER_REQUEST_LOG_PATH)
    if manager_http_request_logs_available(settings.TRAEFIK_MANAGER_REQUEST_LOG_PATH):
        return {"source": "persistent", **status}
    if docker_enabled:
        log_text = await read_docker_container_logs_text(
            container_name=settings.TRAEFIK_MANAGER_BACKEND_CONTAINER_NAME,
            tail_lines=1,
        )
        if log_text is not None:
            return {"source": "docker", **status}
    return {"source": "unavailable", **status}


async def read_manager_settings_history_latency(
    *,
    checked_at: datetime | None = None,
) -> dict[str, object]:
    current = checked_at or datetime.now(timezone.utc)
    log_text, _ = await _read_request_logs(
        docker_enabled=True,
        since=int(
            (current - timedelta(minutes=SETTINGS_HISTORY_LATENCY_WINDOW_MINUTES)).timestamp()
        ),
    )
    return await _aggregate_logs(
        build_settings_history_latency_summary, log_text, checked_at=current,
    )


async def _read_request_logs(*, docker_enabled: bool, since: int) -> tuple[str | None, dict[str, object]]:
    status = await asyncio.to_thread(
        get_manager_http_request_log_status, settings.TRAEFIK_MANAGER_REQUEST_LOG_PATH,
    )
    log_text = await asyncio.to_thread(
        read_manager_http_request_logs, settings.TRAEFIK_MANAGER_REQUEST_LOG_PATH,
    )
    if log_text is not None:
        return log_text, {"source": "persistent", **status}
    if docker_enabled:
        log_text = await read_docker_container_logs_text(
            container_name=settings.TRAEFIK_MANAGER_BACKEND_CONTAINER_NAME,
            tail_lines=settings.TRAEFIK_MANAGER_LOG_TAIL_LINES,
            since=since,
        )
        if log_text is not None:
            return log_text, {"source": "docker", **status}
    return None, {"source": "unavailable", **status}
