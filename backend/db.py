"""Open SQLite connections and apply numbered SQL migrations."""

import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryFile

from backend.config import Settings

MIGRATIONS = Path(__file__).with_name("migrations")
SCHEMA_VERSION = 2
LINUX_MOUNT_INFO = Path("/proc/self/mountinfo")


def is_mount(directory: Path) -> bool:
    """Recognize regular mounts and Linux bind mounts at the database directory."""
    if directory.is_mount():
        return True
    if not LINUX_MOUNT_INFO.is_file():
        return False
    mount_path = os.fsencode(directory)
    for character, escaped in (
        (b"\\", rb"\134"),
        (b" ", rb"\040"),
        (b"\t", rb"\011"),
        (b"\n", rb"\012"),
    ):
        mount_path = mount_path.replace(character, escaped)
    return any(line.split()[4] == mount_path for line in LINUX_MOUNT_INFO.read_bytes().splitlines())


def validate_database_location(settings: Settings) -> None:
    """Require a usable directory, mounted in production, and a regular database file."""
    directory = settings.database_dir.resolve()
    if not directory.is_dir() or (not settings.local and not is_mount(directory)):
        raise RuntimeError(
            "The database directory is missing or the production volume is not mounted."
        )
    database = settings.database
    if database.is_symlink() or (database.exists() and not database.is_file()):
        raise RuntimeError("The SQLite path must be a regular file.")
    with TemporaryFile(dir=directory):
        pass
    if database.exists():
        with database.open("r+b"):
            pass


@contextmanager
def connect(database: Path, *, create: bool = False) -> Iterator[sqlite3.Connection]:
    """Open one connection, commit on success, roll back on error and close."""
    mode = "rwc" if create else "rw"
    connection = sqlite3.connect(f"{database.absolute().as_uri()}?mode={mode}", uri=True, timeout=5)
    try:
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        with connection:
            yield connection
    finally:
        connection.close()


def schema_version(connection: sqlite3.Connection) -> int:
    """Read the database's storage schema version."""
    return connection.execute("PRAGMA user_version").fetchone()[0]


def check_schema(connection: sqlite3.Connection, *, allow_previous: bool = False) -> None:
    """Verify the expected schema version and that the required tables are readable."""
    version = schema_version(connection)
    if version != SCHEMA_VERSION and not (allow_previous and version == 1):
        raise RuntimeError("Unexpected SQLite schema version.")
    if version >= 2:
        connection.execute(
            "SELECT id, folder, position, path, revision, content_hash, payload_json, archived FROM lessons LIMIT 0"
        )
    connection.execute("SELECT id, username, password_hash, created_at FROM users LIMIT 0")
    connection.execute("SELECT token_hash, user_id, expires_at FROM auth_sessions LIMIT 0")
    connection.execute(
        "SELECT row_id, user_id, session_id, ended_at_ms, received_at, payload_json "
        "FROM practice_sessions LIMIT 0"
    )


def apply_migration(connection: sqlite3.Connection, path: Path) -> None:
    """Execute complete SQL statements without sqlite3.executescript's implicit commit."""
    statement = ""
    for line in path.read_text().splitlines(keepends=True):
        statement += line
        if sqlite3.complete_statement(statement):
            connection.execute(statement)
            statement = ""
    if statement.strip():
        raise RuntimeError(f"Incomplete SQL in migration {path.name}.")


def initialize_database(settings: Settings) -> None:
    """Prepare durable SQLite storage and migrate it before the app is ready."""
    validate_database_location(settings)
    with connect(settings.database, create=True) as connection:
        connection.execute("BEGIN IMMEDIATE")
        current = schema_version(connection)
        if current > SCHEMA_VERSION:
            raise RuntimeError("The SQLite schema is newer than this application.")
        for path in sorted(MIGRATIONS.glob("*.sql")):
            version = int(path.name.split("_", 1)[0])
            if version <= current:
                continue
            if version != current + 1 or version > SCHEMA_VERSION:
                raise RuntimeError("Unexpected SQLite migration sequence.")
            apply_migration(connection, path)
            connection.execute(f"PRAGMA user_version = {version}")
            current = version
        check_schema(connection)
