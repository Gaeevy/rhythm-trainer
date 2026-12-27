"""Populate the local SQLite catalog without changing accounts or practice history."""

import argparse
import getpass
import sqlite3
from pathlib import Path
from time import time_ns

import httpx
from fastapi import HTTPException

from backend.backup import snapshot
from backend.config import Settings
from backend.db import connect, initialize_database
from backend.history_contract import decode_json
from backend.lessons import lesson_path, store, validate
from scripts.lessons import API, authenticated_client
from scripts.site import ROOT

PRODUCTION = "https://rhythm-trainer-production.up.railway.app"


def fixtures(*, regressions: bool = False) -> list[dict]:
    """Use the small example suite locally and historical cases in browser tests."""
    folder = ROOT / "test/fixtures" / ("regressions" if regressions else "lessons")
    return [
        {"lesson": decode_json(path.read_bytes()), "archived": False}
        for path in sorted(folder.rglob("*.json"))
    ]


def fetch_catalog(client: httpx.Client) -> list[dict]:
    """Download only lesson data, including archives and original MIDI locations."""
    rows = decode_json(client.get(f"{API}/export/all").raise_for_status().content)
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise ValueError("Invalid catalog export.")
    # Older servers expose original asset paths only in the active catalog.
    if any("path" not in row for row in rows):
        paths = {item["id"]: item["path"] for item in client.get(API).raise_for_status().json()}
        for row in rows:
            if row["lesson"]["id"] in paths:
                row.setdefault("path", paths[row["lesson"]["id"]])
    return rows


def replace_catalog(settings: Settings, rows: list[dict], *, initial: bool = False) -> None:
    """Validate all lessons, then atomically replace the local catalog."""
    if not settings.local:
        raise ValueError("Only a development database can receive lessons.")
    entries = []
    for row in rows:
        lesson = row["lesson"]
        if not isinstance(lesson, dict) or type(row["archived"]) is not bool:
            raise ValueError("Invalid lesson or archive flag.")
        validate(lesson, ROOT)
        path = lesson_path(lesson, ROOT, row.get("path"))
        entries.append((lesson, path, row["archived"]))
    if not any(not archived for _, _, archived in entries):
        raise ValueError("Catalog needs at least one active lesson.")
    with connect(settings.database) as db:
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT 1 FROM lessons LIMIT 1").fetchone():
            if initial:
                return
            backup = settings.database_dir / f"before-catalog-{time_ns()}.sqlite3"
            snapshot(settings.database, backup)
            print(f"Local backup: {backup}")
            db.execute("DELETE FROM lessons")
        for lesson, path, archived in entries:
            store(db, lesson, path, replace=False, archived=archived)


def seed_local(settings: Settings, *, regressions: bool = False) -> None:
    """Initialize an empty development catalog once."""
    if not settings.local:
        raise ValueError("Expected local settings.")
    initialize_database(settings)
    with connect(settings.database) as db:
        if db.execute("SELECT 1 FROM lessons LIMIT 1").fetchone():
            return
    replace_catalog(settings, fixtures(regressions=regressions), initial=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["reset", "pull"])
    parser.add_argument("--db-dir", type=Path)
    parser.add_argument("--origin", default=PRODUCTION)
    parser.add_argument("--user")
    args = parser.parse_args()
    try:
        if args.command == "pull":
            user = args.user or input(f"Owner username at {args.origin}: ").strip()
            with authenticated_client(args.origin, user) as client:
                rows = fetch_catalog(client)
        else:
            rows = fixtures()
        settings = Settings.development(database_dir=args.db_dir)
        initialize_database(settings)
        replace_catalog(settings, rows)
    except (
        OSError,
        EOFError,
        ValueError,
        KeyError,
        TypeError,
        RuntimeError,
        sqlite3.Error,
        HTTPException,
        getpass.GetPassWarning,
        httpx.HTTPError,
    ) as error:
        parser.exit(1, f"Could not replace local lessons: {error}\n")
    print(f"Loaded {len(rows)} lessons into {settings.database}. Reload the app.")


if __name__ == "__main__":
    main()
