from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture
def app() -> FastAPI:
    # Port 1 is never listened on: an accidental real connection fails instead of passing.
    return create_app(
        Settings(
            database_url="postgresql+psycopg://test:test@127.0.0.1:1/test",
            redis_url="redis://127.0.0.1:1/0",
            rabbitmq_url="amqp://test:test@127.0.0.1:1/",
        )
    )


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client
