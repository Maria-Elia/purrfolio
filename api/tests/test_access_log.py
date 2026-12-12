import logging

from purrfolio.main import InternalRequestsFilter


def _record(path: str) -> logging.LogRecord:
    # The arguments uvicorn passes to its access log.
    args = ("172.18.0.2:40000", "GET", path, "1.1", 200)
    return logging.LogRecord(
        "uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d', args, None
    )


def test_internal_requests_are_not_logged() -> None:
    assert not InternalRequestsFilter().filter(_record("/internal/media-auth"))
    assert not InternalRequestsFilter().filter(_record("/internal/tusd-hooks"))
    assert not InternalRequestsFilter().filter(_record("/api/health"))


def test_other_requests_are_logged() -> None:
    assert InternalRequestsFilter().filter(_record("/api/cats"))
    assert InternalRequestsFilter().filter(_record("/internal"))


def test_records_of_another_shape_are_logged() -> None:
    record = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, "something", None, None)
    assert InternalRequestsFilter().filter(record)
