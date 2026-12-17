"""Verify that portable snapshots isolate committed SQLite data."""

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from backend.backup import snapshot, verify
from backend.config import Settings
from backend.db import connect, initialize_database


def test_snapshot_copies_committed_wal_rows_and_refuses_to_overwrite(tmp_path: Path) -> None:
    settings = Settings.development(database_dir=tmp_path)
    initialize_database(settings)
    copy = tmp_path / "snapshot.sqlite3"
    with closing(sqlite3.connect(settings.database)) as original:
        original.execute("PRAGMA journal_mode = WAL")
        original.execute("INSERT INTO users VALUES (1, 'saved', 'hash', 1)")
        original.commit()
        original.execute("INSERT INTO users VALUES (2, 'pending', 'hash', 1)")
        snapshot(settings.database, copy)
        original.rollback()

    verify(copy)
    assert copy.stat().st_mode & 0o077 == 0
    with connect(copy) as restored:
        assert restored.execute("PRAGMA journal_mode").fetchone()[0] == "delete"
        assert [row["username"] for row in restored.execute("SELECT username FROM users")] == [
            "saved"
        ]
    with pytest.raises(FileExistsError, match="new snapshot path"):
        snapshot(settings.database, copy)


def test_invalid_snapshot_is_never_published(tmp_path: Path) -> None:
    settings = Settings.development(database_dir=tmp_path)
    initialize_database(settings)
    with closing(sqlite3.connect(settings.database)) as original:
        original.execute("INSERT INTO auth_sessions VALUES ('hash', 99, 1)")
        original.commit()

    copy = tmp_path / "snapshot.sqlite3"
    with pytest.raises(RuntimeError, match="foreign key"):
        snapshot(settings.database, copy)
    assert not copy.exists()
    assert not list(tmp_path.glob(".rhythm-snapshot-*"))
