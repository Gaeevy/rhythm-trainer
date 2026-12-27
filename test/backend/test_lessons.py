"""Exercise the packaged validator, API, CLI and schema upgrade together."""

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from backend.app import create_app
from backend.auth import COOKIE_NAME, token_hash
from backend.backup import verify
from backend.config import Settings
from backend.db import MIGRATIONS, apply_migration, connect
from scripts.dev_catalog import seed_local
from scripts.lessons import API, lesson_request
from scripts.site import ROOT, build_site

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture(scope="module")
def site(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return build_site(ROOT, output=tmp_path_factory.mktemp("catalog") / "site")


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    settings = Settings.development(database_dir=tmp_path)
    with connect(settings.database, create=True) as db:
        apply_migration(db, MIGRATIONS / "001_initial.sql")
        db.execute("PRAGMA user_version=1")
        for user in ("owner", "player"):
            user_id = db.execute("INSERT INTO users VALUES (NULL, ?, 'hash', 1)", (user,)).lastrowid
            db.execute(
                "INSERT INTO auth_sessions VALUES (?, ?, 9999999999)", (token_hash(user), user_id)
            )
        db.execute("INSERT INTO practice_sessions VALUES (1,1,'original',1,1,'{}')")
    verify(settings.database)
    return settings


@asynccontextmanager
async def service(site: Path, settings: Settings) -> AsyncIterator[AsyncClient]:
    app = create_app(site, settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(
            transport=ASGITransport(app=app),
            base_url=settings.origin,
            headers={"Origin": settings.origin},
        ) as client,
    ):
        yield client


async def test_catalog_access_and_empty_production_start(site: Path, settings: Settings) -> None:
    async with service(site, settings) as client:
        assert (await client.get(API)).status_code == 401
        assert (await client.post(API, json={})).status_code == 401
        client.cookies.set(COOKIE_NAME, "player")
        entries = (await client.get(API)).json()
        assert entries == []
        assert (await client.post(API, json={})).status_code == 403
        assert (await client.patch(f"{API}/x", json={"archived": True})).status_code == 403
        assert (await client.put(f"{API}/x", json={})).status_code == 403
        assert (await client.get(f"{API}/export/all")).status_code == 403
    with connect(settings.database) as db:
        assert db.execute("SELECT session_id FROM practice_sessions").fetchone()[0] == "original"
    verify(settings.database)


async def test_owner_lifecycle(site: Path, settings: Settings, tmp_path: Path) -> None:
    seed_local(settings)
    async with service(site, settings) as client:
        client.cookies.set(COOKIE_NAME, "owner")

        async def run(command: str, argument: str | None = None, status: int = 200):
            response = await client.send(lesson_request(client, command, argument))
            assert response.status_code == status, response.text
            return response.json() if response.content else None

        async def entry() -> dict:
            return next(item for item in await run("list") if item["id"] == "new-drill")

        lesson = await run("get", "test-dynamics")
        lesson.update(id="new-drill", group="New drills")
        path = tmp_path / "lesson.json"
        path.write_text(json.dumps(lesson))
        await run("add", str(path), 201)
        await run("add", str(path), 409)
        assert (await client.post(API, json={**lesson, "id": "different"})).status_code == 409
        first = await entry()
        lesson.update(title="Revised", order=2)
        path.write_text(json.dumps(lesson))
        await run("update", str(path))
        assert (await entry())["lessonRevision"] == first["lessonRevision"]
        url = f"{API}/new-drill"
        assert (await client.get(url, params={"digest": first["contentHash"]})).status_code == 409
        lesson["tracks"][0]["dynamics"] = {"accents": [0]}
        assert (await client.put(url, json=lesson)).status_code == 200
        assert (await entry())["lessonRevision"] != first["lessonRevision"]
        await run("archive", "new-drill", 204)
        assert (await client.get(url)).status_code == 404
        assert {
            "lesson": lesson,
            "archived": True,
            "path": "New drills/new-drill.json",
        } in await run("export")
        await run("restore", "new-drill", 204)
        await run("archive", "test-dynamics", 204)

    async with service(site, settings) as restarted:
        restarted.cookies.set(COOKIE_NAME, "owner")
        assert (await restarted.get(url)).json() == lesson
        assert (await restarted.get(f"{API}/test-dynamics")).status_code == 404


async def test_validation_and_asset_location(site: Path, settings: Settings) -> None:
    seed_local(settings)
    async with service(site, settings) as client:
        client.cookies.set(COOKIE_NAME, "owner")
        url = f"{API}/test-backing"
        song = (await client.get(url)).json()
        for invalid in (
            {"id": "another"},
            {"practice": {}},
            {"tracks": [{"instrument": "snare", "notes": [0, 0]}]},
            {"notation": {"feel": "slow"}},
            {"backing": {"midi": "missing.mid", "bars": 1}},
        ):
            assert (await client.put(url, json={**song, **invalid})).status_code == 422
        assert (await client.get(url)).json() == song
        song["group"] = "Moved"
        assert (await client.put(url, json=song)).status_code == 200
        clip = next(item for item in (await client.get(API)).json() if item["id"] == song["id"])
        assert Path(clip["path"]).parent.as_posix() == "Songs/Autumn Leaves"


async def test_history_alias_requires_exact_revision(site: Path, settings: Settings) -> None:
    lesson_id = "jazz-paradiddles-02-04-downbeat-accents"
    source = ROOT / "test/fixtures/regressions/Jazz Paradiddles" / f"{lesson_id}.json"
    lesson = json.loads(source.read_text())
    alias = json.loads((ROOT / "config/dynamics-v2-lesson-revisions.json").read_text())[lesson_id]
    async with service(site, settings) as client:
        client.cookies.set(COOKIE_NAME, "owner")
        assert (await client.post(API, json=lesson)).status_code == 201
        (entry,) = (await client.get(API)).json()
        assert entry["lessonRevision"] == alias["to"]
        assert entry["previousDynamicsRevision"] == alias["from"]
        lesson["tracks"][0].pop("dynamics")
        assert (await client.put(f"{API}/{lesson_id}", json=lesson)).status_code == 200
        (changed,) = (await client.get(API)).json()
        assert changed["lessonRevision"] != entry["lessonRevision"]
        assert "previousDynamicsRevision" not in changed
