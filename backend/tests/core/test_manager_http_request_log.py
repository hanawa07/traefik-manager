import json
import logging

import pytest

from app.core.logging_config import JsonFormatter
from app.core.manager_http_request_log import (
    create_manager_http_request_log_handler,
    get_manager_http_request_log_status,
    manager_http_request_logs_available,
    read_manager_http_request_logs,
)


def test_request_log_handler_writes_json_and_reader_keeps_rotation_order(tmp_path):
    target = tmp_path / "manager-http-requests.jsonl"
    target.with_name(f"{target.name}.2").write_text("oldest\n", encoding="utf-8")
    target.with_name(f"{target.name}.1").write_text("older\n", encoding="utf-8")

    handler = create_manager_http_request_log_handler(str(target))
    handler.setFormatter(JsonFormatter())
    record = logging.LogRecord(
        name="app.request",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="요청 완료",
        args=(),
        exc_info=None,
    )
    record.path = "/api/v1/services"
    record.status_code = 404
    handler.emit(record)
    handler.close()

    lines = read_manager_http_request_logs(str(target)).splitlines()
    assert lines[:2] == ["oldest", "older"]
    assert json.loads(lines[2])["status_code"] == 404
    status = get_manager_http_request_log_status(str(target))
    assert status["file_count"] == 3
    assert status["max_file_count"] == 6
    assert status["rotated_file_count"] == 2
    assert status["size_bytes"] > 0
    assert status["capacity_bytes"] == 30 * 1024 * 1024
    assert manager_http_request_logs_available(str(target)) is True


def test_request_log_reader_returns_none_without_files(tmp_path):
    target = str(tmp_path / "missing.jsonl")
    assert read_manager_http_request_logs(target) is None
    assert get_manager_http_request_log_status(target)["file_count"] == 0
    assert manager_http_request_logs_available(target) is False


def test_request_log_handler_excludes_synthetic_requests(tmp_path):
    target = tmp_path / "manager-http-requests.jsonl"
    handler = create_manager_http_request_log_handler(str(target))
    handler.setFormatter(JsonFormatter())

    normal = logging.LogRecord(
        name="app.request",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="요청 완료",
        args=(),
        exc_info=None,
    )
    normal.path = "/api/v1/services"
    normal.status_code = 200
    synthetic = logging.LogRecord(
        name="app.request",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="요청 완료",
        args=(),
        exc_info=None,
    )
    synthetic.path = "/api/v1/services"
    synthetic.status_code = 200
    synthetic.synthetic = True

    handler.handle(normal)
    handler.handle(synthetic)
    handler.close()

    lines = read_manager_http_request_logs(str(target)).splitlines()
    assert len(lines) == 1
    assert json.loads(lines[0])["path"] == "/api/v1/services"


@pytest.mark.parametrize("failure", ["write", "rotation"])
def test_request_log_write_failures_are_visible_until_a_successful_write(tmp_path, monkeypatch, capsys, failure):
    target = tmp_path / "requests.jsonl"
    handler = create_manager_http_request_log_handler(str(target))
    record = logging.LogRecord("app.request", logging.INFO, __file__, 1, "fixture", (), None)
    handler.handle(record)
    original_stream = handler.stream

    def fail(*_args):
        raise OSError("private failure detail")

    class BrokenStream:
        write = staticmethod(fail)

        def __getattr__(self, name):
            return getattr(original_stream, name)

    try:
        with monkeypatch.context() as patch:
            if failure == "write":
                patch.setattr(handler, "stream", BrokenStream())
            else:
                patch.setattr(handler, "maxBytes", 1)
                patch.setattr(handler, "doRollover", fail)
            handler.handle(record)
            assert manager_http_request_logs_available(str(target)) is True
            state = get_manager_http_request_log_status(str(target))
            assert state["write_failed"] is True
            assert "private failure detail" not in json.dumps(state)
        record.synthetic = True
        handler.handle(record)
        assert get_manager_http_request_log_status(str(target))["write_failed"] is True
        record.synthetic = False
        handler.handle(record)
        assert get_manager_http_request_log_status(str(target))["write_failed"] is False
    finally:
        handler.close()
    capsys.readouterr()
