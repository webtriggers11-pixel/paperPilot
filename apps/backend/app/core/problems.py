"""The one error format of the API: RFC 9457 problem details, with a request ID."""

import logging
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException

from app.core.request_id import HEADER

logger = logging.getLogger(__name__)

MEDIA_TYPE = "application/problem+json"


class FieldError(BaseModel):
    field: str
    message: str


class Problem(BaseModel):
    type: str = "about:blank"
    title: str
    status: int
    detail: str | None = None
    instance: str
    request_id: str
    errors: list[FieldError] | None = None


# `model` puts the Problem schema into the OpenAPI components that `$ref` points to.
OPENAPI_RESPONSES = {
    "default": {
        "description": "Error",
        "model": Problem,
        "content": {MEDIA_TYPE: {"schema": {"$ref": "#/components/schemas/Problem"}}},
    }
}


def install(app: FastAPI) -> None:
    app.add_exception_handler(HTTPException, _http_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(Exception, _unexpected_error)


async def _http_error(request: Request, error: HTTPException) -> JSONResponse:
    title = HTTPStatus(error.status_code).phrase
    detail = str(error.detail) if error.detail and error.detail != title else None
    return _respond(request, error.status_code, detail=detail, headers=error.headers)


async def _validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
    # The rejected input is left out on purpose: it may hold invoice data or secrets.
    errors = [
        FieldError(field=".".join(str(part) for part in item["loc"]), message=item["msg"])
        for item in error.errors()
    ]
    return _respond(request, 422, detail="The request is not valid.", errors=errors)


async def _unexpected_error(request: Request, error: Exception) -> JSONResponse:
    logger.error("unhandled error, request_id=%s", request.state.request_id, exc_info=error)
    return _respond(request, 500)


def _respond(
    request: Request,
    status: int,
    *,
    detail: str | None = None,
    errors: list[FieldError] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    request_id = request.state.request_id
    problem = Problem(
        title=HTTPStatus(status).phrase,
        status=status,
        detail=detail,
        instance=request.url.path,
        request_id=request_id,
        errors=errors,
    )
    return JSONResponse(
        problem.model_dump(exclude_none=True),
        status_code=status,
        media_type=MEDIA_TYPE,
        # 500s are sent from outside RequestIdMiddleware, so the header is set here as well.
        headers={**(headers or {}), HEADER: request_id},
    )
