"""Create and check portable SQLite snapshots."""

import argparse
import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import NamedTemporaryFile

from backend.db import check_schema


def verify(database: Path) -> None:
    """Check the application schema, SQLite integrity and foreign keys."""
    with closing(
        sqlite3.connect(f"{database.absolute().as_uri()}?mode=ro", uri=True)
    ) as connection:
        check_schema(connection, allow_previous=True)
        if connection.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise RuntimeError("SQLite integrity check failed.")
        if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
            raise RuntimeError("SQLite foreign key check failed.")


def snapshot(source: Path, destination: Path) -> None:
    """Publish a verified, private, standalone snapshot at a new path."""
    if destination.exists() or destination.is_symlink():
        raise FileExistsError("Choose a new snapshot path.")
    with NamedTemporaryFile(prefix=".rhythm-snapshot-", dir=destination.parent) as temporary:
        with (
            closing(sqlite3.connect(f"{source.absolute().as_uri()}?mode=ro", uri=True)) as original,
            closing(sqlite3.connect(temporary.name)) as copy,
        ):
            check_schema(original)
            original.backup(copy)
            copy.execute("PRAGMA journal_mode = DELETE")
        verify(Path(temporary.name))
        # Publish on the same filesystem and refuse to replace a concurrent backup.
        destination.hardlink_to(temporary.name)


def main() -> None:
    """Run the requested snapshot operation and return a nonzero status on failure."""
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("snapshot")
    create.add_argument("source", type=Path)
    create.add_argument("destination", type=Path)
    check = commands.add_parser("verify")
    check.add_argument("database", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "snapshot":
            snapshot(args.source, args.destination)
        else:
            verify(args.database)
    except (OSError, RuntimeError, sqlite3.Error) as error:
        parser.exit(1, f"{error}\n")
    print("SQLite snapshot verified.")


if __name__ == "__main__":
    main()
