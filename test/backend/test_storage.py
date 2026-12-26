"""Check startup, transaction rollback, and SQLite ownership constraints."""

import sqlite3
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from backend import db
from backend.app import create_app
from backend.config import Settings
from backend.db import connect, initialize_database, schema_version


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
def site(tmp_path: Path) -> Path:
    site = tmp_path / "site"
    site.mkdir()
    (site / "index.html").write_text("<html></html>")
    return site


@pytest.mark.anyio
async def test_health_checks_database_after_startup(site: Path, tmp_path: Path) -> None:
    settings = Settings.development(database_dir=tmp_path)
    app = create_app(site, settings=settings)
    async with AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as client:
        assert (await client.get("/healthz")).status_code == 503
        async with app.router.lifespan_context(app):
            assert (await client.get("/healthz")).json() == {"status": "ok"}
            settings.database.unlink()
            health = await client.get("/healthz")
            assert health.status_code == 503
            assert health.headers["cache-control"] == "no-store"
            assert not settings.database.exists()


@pytest.mark.anyio
async def test_rejects_missing_local_directory(site: Path, tmp_path: Path) -> None:
    settings = Settings.development(database_dir=tmp_path / "missing")
    app = create_app(site, settings=settings)
    with pytest.raises(RuntimeError, match="directory is missing"):
        async with app.router.lifespan_context(app):
            pytest.fail("Startup became ready")


@pytest.mark.anyio
async def test_rejects_unmounted_production_directory(site: Path, tmp_path: Path) -> None:
    settings = Settings(tmp_path, "https://trainer.example")
    app = create_app(site, settings=settings)
    with pytest.raises(RuntimeError, match="volume is not mounted"):
        async with app.router.lifespan_context(app):
            pytest.fail("Startup became ready")
    assert not settings.database.exists()


def test_rejects_database_under_static_root(site: Path) -> None:
    settings = Settings.development(database_dir=site)
    with pytest.raises(RuntimeError, match="outside the static site"):
        create_app(site, settings=settings)


def test_rejects_database_path_that_is_a_directory(tmp_path: Path) -> None:
    settings = Settings.development(database_dir=tmp_path)
    settings.database.mkdir()
    with pytest.raises(RuntimeError, match="regular file"):
        initialize_database(settings)


def test_bind_mount_path_can_include_spaces(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    mount = tmp_path / "mounted volume"
    mount.mkdir()
    mountinfo = tmp_path / "mountinfo"
    mountinfo.write_text(f"9 6 8:1 /data {str(mount).replace(' ', r'\040')} rw - ext4 /dev/x rw\n")
    monkeypatch.setattr(db, "LINUX_MOUNT_INFO", mountinfo)
    assert db.is_mount(mount)
    assert not db.is_mount(tmp_path)


@pytest.mark.anyio
async def test_migration_failure_leaves_no_partial_schema(
    site: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    migrations = tmp_path / "migrations"
    migrations.mkdir()
    migration = migrations / "001_broken.sql"
    migration.write_text("CREATE TABLE partial (id INTEGER);\nINSERT INTO missing VALUES (1);\n")
    monkeypatch.setattr(db, "MIGRATIONS", migrations)
    settings = Settings.development(database_dir=tmp_path)
    app = create_app(site, settings=settings)
    with pytest.raises(sqlite3.OperationalError, match="no such table"):
        async with app.router.lifespan_context(app):
            pytest.fail("Startup became ready")
    with connect(settings.database) as connection:
        assert schema_version(connection) == 0
        assert connection.execute("SELECT name FROM sqlite_schema").fetchall() == []


@pytest.mark.parametrize("version", [1, 2, 3])
def test_rejects_missing_or_newer_schema(tmp_path: Path, version: int) -> None:
    settings = Settings.development(database_dir=tmp_path)
    with connect(settings.database, create=True) as connection:
        connection.execute(f"PRAGMA user_version = {version}")
    with pytest.raises((RuntimeError, sqlite3.Error)):
        initialize_database(settings)
    with connect(settings.database) as connection:
        assert schema_version(connection) == version


def test_constraints_are_active_on_each_connection(tmp_path: Path) -> None:
    settings = Settings.development(database_dir=tmp_path)
    initialize_database(settings)
    initialize_database(settings)
    with connect(settings.database) as connection:
        connection.execute("INSERT INTO users VALUES (1, 'a', 'hash', 1), (2, 'b', 'hash', 1)")
        with pytest.raises(sqlite3.IntegrityError, match="UNIQUE"):
            connection.execute("INSERT INTO users VALUES (3, 'a', 'hash', 1)")
        with pytest.raises(sqlite3.IntegrityError, match="FOREIGN KEY"):
            connection.execute("INSERT INTO auth_sessions VALUES ('hash', 999, 1)")
        insert = (
            "INSERT INTO practice_sessions "
            "(user_id, session_id, ended_at_ms, received_at, payload_json) VALUES (?, ?, 1, 1, ?)"
        )
        with pytest.raises(sqlite3.IntegrityError, match="FOREIGN KEY"):
            connection.execute(insert, (999, "session", "{}"))
        with pytest.raises(sqlite3.IntegrityError, match="CHECK"):
            connection.execute(insert, (1, "session", "invalid"))
        connection.execute(insert, (1, "session", "{}"))
        with pytest.raises(sqlite3.IntegrityError, match="UNIQUE"):
            connection.execute(insert, (1, "session", "{}"))
        connection.execute(insert, (2, "session", "{}"))
        assert [
            tuple(row)
            for row in connection.execute(
                "SELECT row_id, user_id FROM practice_sessions ORDER BY row_id"
            )
        ] == [(1, 1), (2, 2)]
