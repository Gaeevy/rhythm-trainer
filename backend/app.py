"""Serve a packaged Rhythm Trainer build and authenticated API."""

import os
import re
import sqlite3
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.requests import Request
from starlette.types import Scope

from backend.auth import auth_routes
from backend.config import RAILWAY_HEALTH_HOST, Settings
from backend.db import check_schema, connect, initialize_database
from backend.history import history_routes
from backend.lessons import lesson_routes, seed_lessons

DEFAULT_SITE = Path(__file__).resolve().parent.parent / "_backend_site"
VERSIONED_ASSET = re.compile(r"runtime/[0-9a-f]{16}/")


class SiteFiles(StaticFiles):
    """Revalidate the entry point and cache content-hashed release files."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        if VERSIONED_ASSET.match(path) and response.status_code in {200, 206, 304}:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        else:
            response.headers["Cache-Control"] = "no-cache"
        return response


def create_app(site_dir: Path | None = None, *, settings: Settings | None = None) -> FastAPI:
    """Create the service and validate its database during ASGI startup."""
    site = (
        site_dir
        if site_dir is not None
        else Path(os.environ.get("RHYTHM_TRAINER_SITE_DIR", DEFAULT_SITE))
    )
    if not (site / "index.html").is_file():
        raise RuntimeError(
            f"No built site at {site}. Run scripts/site.py build --backend --output first."
        )

    if settings is None:
        settings = Settings.from_environment()
    if settings.database.resolve().is_relative_to(site.resolve()):
        raise RuntimeError("Keep the SQLite database outside the static site directory.")

    runtime = next((site / "runtime").glob("*/lessons"), None)
    if runtime:
        runtime = runtime.parent

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        initialize_database(settings)
        if runtime:
            seed_lessons(settings.database, runtime)
        app.state.ready = True
        try:
            yield
        finally:
            app.state.ready = False

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.ready = False
    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    api.state.settings = settings
    api.include_router(auth_routes(settings))
    api.include_router(history_routes(settings.database))
    if runtime:
        api.include_router(lesson_routes(settings.database, runtime))
    allowed_origins = {settings.host: settings.origin}
    if settings.local:
        allowed_origins[settings.host.replace("localhost", "127.0.0.1")] = settings.origin.replace(
            "localhost", "127.0.0.1"
        )

    @app.get("/healthz")
    def health(response: Response) -> dict[str, str]:
        response.headers["Cache-Control"] = "no-store"
        try:
            if not app.state.ready:
                raise RuntimeError("Database startup has not completed.")
            with connect(settings.database) as connection:
                check_schema(connection)
        except RuntimeError, sqlite3.Error:
            response.status_code = 503
            return {"status": "unavailable"}
        return {"status": "ok"}

    @api.exception_handler(sqlite3.Error)
    async def database_unavailable(request: Request, error: sqlite3.Error) -> JSONResponse:
        return JSONResponse({"detail": "Database unavailable."}, status_code=503)

    @app.middleware("http")
    async def protect_requests(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        path = request.scope["path"]
        is_api = path == "/api" or path.startswith("/api/")
        hosts = [host.lower() for host in request.headers.getlist("host")]
        origin = allowed_origins.get(hosts[0]) if len(hosts) == 1 else None
        railway_probe = (
            not settings.local
            and path == "/healthz"
            and request.method == "GET"
            and hosts == [RAILWAY_HEALTH_HOST]
        )
        if origin is None and not railway_probe:
            response = JSONResponse({"detail": "Invalid host."}, status_code=400)
        elif (
            is_api
            and request.method not in {"GET", "HEAD", "OPTIONS"}
            and request.headers.getlist("origin") != [origin]
        ):
            response = JSONResponse({"detail": "Invalid origin."}, status_code=403)
        else:
            response = await call_next(request)
        if is_api or path == "/healthz":
            response.headers["Cache-Control"] = "no-store"
        return response

    app.mount("/api", api)
    app.mount("/", SiteFiles(directory=site, html=True))
    return app
