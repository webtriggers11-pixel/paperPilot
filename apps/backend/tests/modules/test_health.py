import asyncio

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import settings


async def passes() -> None:
    return None


async def fails() -> None:
    raise ConnectionError("amqp://user:secret@host")


async def hangs() -> None:
    await asyncio.sleep(30)


def test_live_is_ok_while_every_service_is_down(client: TestClient) -> None:
    response = client.get("/api/v1/health/live")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_ready_when_every_service_answers(app: FastAPI, client: TestClient) -> None:
    app.state.checks = {"database": passes, "redis": passes}

    response = client.get("/api/v1/health/ready")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "services": {"database": "ok", "redis": "ok"}}


def test_not_ready_names_the_failing_service_without_leaking_its_error(
    app: FastAPI, client: TestClient
) -> None:
    app.state.checks = {"database": passes, "rabbitmq": fails}

    response = client.get("/api/v1/health/ready")

    assert response.status_code == 503
    assert response.json() == {
        "status": "unavailable",
        "services": {"database": "ok", "rabbitmq": "unavailable"},
    }


def test_a_hanging_service_counts_as_unavailable(app: FastAPI, client: TestClient) -> None:
    app.state.check_timeout = 0.01
    app.state.checks = {"redis": hangs}

    response = client.get("/api/v1/health/ready")

    assert response.status_code == 503
    assert response.json()["services"] == {"redis": "unavailable"}


def test_the_real_checks_report_unreachable_services() -> None:
    nowhere = settings("postgresql+psycopg://test:test@127.0.0.1:1/test", "redis://127.0.0.1:1/0")
    with TestClient(create_app(nowhere)) as client:
        response = client.get("/api/v1/health/ready")

    assert response.status_code == 503
    assert response.json()["services"] == {
        "database": "unavailable",
        "redis": "unavailable",
        "rabbitmq": "unavailable",
    }
