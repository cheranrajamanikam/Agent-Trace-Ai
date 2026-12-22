from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import (
    analysis,
    auth,
    evaluations,
    failtape,
    governance,
    health,
    intelligence,
    live,
    platform,
    projects,
    regressions,
    tapes,
    traces,
)
from app.core.config import get_settings
from app.core.events import event_broker
from app.core.rate_limit import rate_limiter

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    event_broker.set_loop(asyncio.get_running_loop())
    yield


app = FastAPI(
    title="FailTape (AgentTrace AI)",
    version="0.2.0",
    description=(
        "Turn failed AI agent runs into deterministic offline regression tests so the bug cannot ship again. "
        "Backwards-compatible with AgentTrace AI APIs and keys."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def limit_request_body_size(request: Request, call_next):
    if settings.rate_limit_enabled:
        client_host = request.client.host if request.client else "unknown"
        path = request.url.path
        if path.startswith("/api/v1/auth/"):
            if not rate_limiter.check("auth", client_host, settings.rate_limit_auth_per_minute):
                return JSONResponse(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    content={"detail": "Rate limit exceeded for authentication requests."},
                )
        elif path.startswith("/api/v1/traces/ingest") and not rate_limiter.check(
            "ingest", client_host, settings.rate_limit_ingest_per_minute
        ):
            return JSONResponse(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                content={"detail": "Rate limit exceeded for trace ingestion requests."},
            )

    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > settings.max_request_body_bytes:
                return JSONResponse(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    content={
                        "detail": (
                            f"Request body exceeds limit of "
                            f"{settings.max_request_body_bytes} bytes."
                        )
                    },
                )
        except ValueError:
            pass
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": "Validation error", "errors": exc.errors()},
    )


@app.exception_handler(Exception)
async def generic_exception_handler(_request: Request, _exc: Exception) -> JSONResponse:
    # Never leak internal stack traces or secrets to clients.
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "An internal server error occurred."},
    )


app.include_router(health.router)
app.include_router(auth.router)
app.include_router(projects.router)
app.include_router(traces.router)
app.include_router(tapes.router)
app.include_router(failtape.router)
app.include_router(analysis.router)
app.include_router(regressions.router)
app.include_router(evaluations.router)
app.include_router(live.router)
app.include_router(intelligence.router)
app.include_router(governance.router)
app.include_router(platform.router)
