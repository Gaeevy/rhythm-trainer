"""Protect the local catalog across setup, refresh and failed imports."""

import json
import sqlite3
from pathlib import Path

import httpx
import pytest
from fastapi import HTTPException

from backend.backup import verify
from backend.config import Settings
from backend.db import connect
from scripts.dev_catalog import fetch_catalog, fixtures, replace_catalog, seed_local
from scripts.lessons import API


def catalog(settings: Settings) -> list[tuple]:
    with connect(settings.database) as db:
        return [tuple(row) for row in db.execute("SELECT * FROM lessons ORDER BY id")]


def test_local_seed_pull_and_reset(tmp_path: Path) -> None:
    settings = Settings.development(database_dir=tmp_path)
    seed_local(settings)
    original = catalog(settings)
    assert len(original) == 5
    with connect(settings.database) as db:
        db.execute("INSERT INTO users VALUES (1,'local','hash',1)")
        db.execute("INSERT INTO practice_sessions VALUES (1,1,'local-session',1,1,'{}')")
    song = next(row for row in fixtures() if "backing" in row["lesson"])
    song["lesson"]["group"] = "Moved"
    song["path"] = "Songs/Autumn Leaves/old.json"
    archived = {**song, "archived": True, "lesson": {**song["lesson"], "id": "older"}}

    def export(request: httpx.Request) -> httpx.Response:
        assert (request.method, request.url.path) == ("GET", f"{API}/export/all")
        return httpx.Response(200, json=[song, archived])

    with httpx.Client(
        base_url="https://example.test", transport=httpx.MockTransport(export)
    ) as client:
        replace_catalog(settings, fetch_catalog(client))
    seed_local(settings)
    with connect(settings.database) as db:
        assert [
            tuple(row) for row in db.execute("SELECT id, path, archived FROM lessons ORDER BY id")
        ] == [("older", song["path"], 1), ("test-backing", song["path"], 0)]
    (backup,) = tmp_path.glob("before-catalog-*.sqlite3")
    verify(backup)
    with connect(backup) as db:
        assert db.execute("SELECT count(*) FROM lessons").fetchone()[0] == len(original)
    replace_catalog(settings, fixtures())
    assert catalog(settings) == original
    with connect(settings.database) as db:
        assert db.execute("SELECT username FROM users").fetchone()[0] == "local"
        assert (
            db.execute("SELECT session_id FROM practice_sessions").fetchone()[0] == "local-session"
        )


def test_previous_export_uses_active_asset_locations(tmp_path: Path) -> None:
    settings = Settings.development(database_dir=tmp_path)
    seed_local(settings)
    song = next(row for row in fixtures() if "backing" in row["lesson"])
    song["lesson"]["group"] = "Moved"

    def legacy(request: httpx.Request) -> httpx.Response:
        if request.url.path == API:
            return httpx.Response(
                200, json=[{"id": "test-backing", "path": "Songs/Autumn Leaves/old.json"}]
            )
        return httpx.Response(200, json=[song])

    with httpx.Client(
        base_url="https://example.test", transport=httpx.MockTransport(legacy)
    ) as client:
        replace_catalog(settings, fetch_catalog(client))
    with connect(settings.database) as db:
        payload = db.execute("SELECT payload_json FROM lessons").fetchone()["payload_json"]
        assert json.loads(payload) == song["lesson"]


def test_bad_imports_keep_existing_catalog(tmp_path: Path) -> None:
    settings = Settings.development(database_dir=tmp_path)
    seed_local(settings)
    original = catalog(settings)
    row = next(item for item in fixtures() if "backing" in item["lesson"])
    for rows in (
        [],
        [{**row, "archived": True}],
        [{**row, "path": "../bad.json"}],
        [{**row, "path": "missing/bad.json"}],
        [{**row, "archived": 1}],
    ):
        with pytest.raises(ValueError):
            replace_catalog(settings, rows)
    with pytest.raises(HTTPException):
        replace_catalog(settings, [{**row, "lesson": {**row["lesson"], "tracks": []}}])
    with pytest.raises(sqlite3.IntegrityError):
        replace_catalog(settings, [row, row])
    assert catalog(settings) == original


def test_refuse_production_settings(tmp_path: Path) -> None:
    settings = Settings(tmp_path, "https://example.test")
    with pytest.raises(ValueError):
        replace_catalog(settings, fixtures())
    with pytest.raises(ValueError):
        seed_local(settings)
    assert not settings.database.exists()
