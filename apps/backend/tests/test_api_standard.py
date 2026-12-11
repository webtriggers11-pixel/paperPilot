"""The HTTP contract every endpoint inherits: error format and request IDs."""

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient


@pytest.fixture(autouse=True)
def routes(app: FastAPI) -> None:
    @app.get("/numbers/{number}")
    async def number(number: int) -> int:
        return number

    @app.get("/limited")
    async def limited() -> None:
        raise HTTPException(429, "Slow down.", headers={"Retry-After": "5"})

    @app.get("/broken")
    async def broken() -> None:
        raise RuntimeError("password=hunter2")


def test_unknown_path_is_a_problem(client: TestClient) -> None:
    response = client.get("/api/v1/nope", headers={"X-Request-ID": "caller-id-1"})

    assert response.status_code == 404
    assert response.headers["content-type"] == "application/problem+json"
    assert response.json() == {
        "type": "about:blank",
        "title": "Not Found",
        "status": 404,
        "instance": "/api/v1/nope",
        "request_id": "caller-id-1",
    }


def test_http_error_keeps_its_detail_and_headers(client: TestClient) -> None:
    response = client.get("/limited")

    assert response.status_code == 429
    assert response.json()["detail"] == "Slow down."
    assert response.headers["retry-after"] == "5"


def test_validation_error_names_the_field_but_not_the_input(client: TestClient) -> None:
    response = client.get("/numbers/hunter2")

    assert response.status_code == 422
    assert response.headers["content-type"] == "application/problem+json"
    assert [error["field"] for error in response.json()["errors"]] == ["path.number"]
    assert "hunter2" not in str(response.json()["errors"])


def test_unexpected_error_is_a_problem_that_hides_the_cause(client: TestClient) -> None:
    response = client.get("/broken")

    assert response.status_code == 500
    assert response.headers["content-type"] == "application/problem+json"
    assert response.headers["x-request-id"] == response.json()["request_id"]
    assert "hunter2" not in response.text


def test_well_formed_request_id_is_echoed(client: TestClient) -> None:
    response = client.get("/api/v1/health/live", headers={"X-Request-ID": "abc-12345"})

    assert response.headers["x-request-id"] == "abc-12345"


@pytest.mark.parametrize("bad", ["short", "has spaces in it", "x" * 65])
def test_malformed_request_id_is_replaced(client: TestClient, bad: str) -> None:
    response = client.get("/api/v1/health/live", headers={"X-Request-ID": bad})

    assert response.headers["x-request-id"] != bad
    assert len(response.headers["x-request-id"]) == 32


def test_openapi_documents_the_problem_format(client: TestClient) -> None:
    schema = client.get("/api/v1/openapi.json").json()

    assert "Problem" in schema["components"]["schemas"]
    error = schema["paths"]["/api/v1/health/live"]["get"]["responses"]["default"]
    assert "application/problem+json" in error["content"]
