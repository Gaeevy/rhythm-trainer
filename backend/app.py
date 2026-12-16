"""Serve a packaged Rhythm Trainer build and reserve the API namespace."""

import os
import re
from collections.abc import Awaitable, Callable
from pathlib import Path

from fastapi import FastAPI, Response
from fastapi.staticfiles import StaticFiles
from starlette.requests import Request
from starlette.types import Scope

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


def create_app(site_dir: Path | None = None) -> FastAPI:
    """Create the local service for a built site directory."""
    site = (
        site_dir
        if site_dir is not None
        else Path(os.environ.get("RHYTHM_TRAINER_SITE_DIR", DEFAULT_SITE))
    )
    if not (site / "index.html").is_file():
        raise RuntimeError(
            f"No built site at {site}. Run scripts/site.py build --backend --output first."
        )

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @app.get("/healthz")
    def health(response: Response) -> dict[str, str]:
        response.headers["Cache-Control"] = "no-store"
        return {"status": "ok"}

    @api.middleware("http")
    async def do_not_cache(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    app.mount("/api", api)
    app.mount("/", SiteFiles(directory=site, html=True))
    return app
