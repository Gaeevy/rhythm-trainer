"""Verify that the local service serves the published artifact and API namespace."""

import re
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from backend.app import create_app
from backend.config import Settings
from scripts.site import ROOT, build_site


@pytest.fixture(scope="module")
def site(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return build_site(ROOT, output=tmp_path_factory.mktemp("backend") / "site", backend=True)


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
async def client(site: Path, tmp_path: Path) -> AsyncIterator[AsyncClient]:
    settings = Settings.development(database_dir=tmp_path)
    app = create_app(site, settings=settings)
    async with (
        AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as client,
        app.router.lifespan_context(app),
    ):
        yield client


@pytest.mark.anyio
async def test_health_and_index(client: AsyncClient) -> None:
    health = await client.get("/healthz")
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}
    assert health.headers["cache-control"] == "no-store"
    index = await client.get("/")
    assert index.status_code == 200
    assert index.headers["content-type"].startswith("text/html")
    assert index.headers["cache-control"] == "no-cache"
    assert '<meta name="rhythm-trainer-mode" content="backend">' in index.text
    revalidated = await client.get("/", headers={"If-None-Match": index.headers["etag"]})
    assert revalidated.status_code == 304
    assert revalidated.headers["cache-control"] == "no-cache"


@pytest.mark.anyio
async def test_runtime_asset_types_and_cache(client: AsyncClient, site: Path) -> None:
    index = (await client.get("/")).text
    base = re.search(r'<base href="\./(runtime/[0-9a-f]{16}/)">', index)
    assert base is not None
    release = base[1]
    wave = next((site / release / "assets").rglob("*.wav")).relative_to(site / release)
    midi = next((site / release / "lessons").rglob("*.mid")).relative_to(site / release)
    lesson = next((site / release / "lessons").rglob("*.json")).relative_to(site / release)
    for path, content_types in (
        ("src/app.js", ("text/javascript", "application/javascript")),
        ("generated/lesson-catalog.js", ("text/javascript", "application/javascript")),
        ("style.css", "text/css"),
        (lesson, "application/json"),
        (wave, "audio/"),
        (midi, "audio/"),
    ):
        asset = await client.get(f"/{release}{path}")
        assert asset.status_code == 200, path
        assert asset.headers["content-type"].startswith(content_types), path
        assert asset.headers["cache-control"] == "public, max-age=31536000, immutable"
    segment = await client.get(f"/{release}{wave}", headers={"Range": "bytes=0-3"})
    assert segment.status_code == 206
    assert segment.content == b"RIFF"
    head = await client.head(f"/{release}src/app.js")
    assert head.status_code == 200
    assert head.content == b""


@pytest.mark.anyio
async def test_missing_api_and_static_files_return_404(client: AsyncClient) -> None:
    api = await client.get("/api/v1/missing")
    assert api.status_code == 404
    assert api.headers["content-type"] == "application/json"
    assert api.headers["cache-control"] == "no-store"
    missing = await client.get("/runtime/0123456789abcdef/missing.js")
    assert missing.status_code == 404
    assert "immutable" not in missing.headers.get("cache-control", "")
    assert (await client.get("/pyproject.toml")).status_code == 404


@pytest.mark.anyio
async def test_site_directory_from_environment(
    site: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("RHYTHM_TRAINER_SITE_DIR", str(site))
    settings = Settings.development(database_dir=tmp_path)
    async with AsyncClient(
        transport=ASGITransport(app=create_app(settings=settings)), base_url=settings.origin
    ) as client:
        assert (await client.get("/")).status_code == 200


def test_missing_artifact_fails_at_startup(tmp_path: Path) -> None:
    with pytest.raises(RuntimeError, match="No built site"):
        create_app(tmp_path)
