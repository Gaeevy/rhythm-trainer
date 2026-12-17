"""Create the v1 account, rotate its password or revoke all sessions."""

import argparse
import getpass
import sqlite3
import time
import warnings
from pathlib import Path

from argon2 import PasswordHasher

from backend.config import Settings
from backend.db import check_schema, connect, initialize_database, validate_database_location

PASSWORD_HASHER = PasswordHasher()
USERNAME_LIMIT = 128
PASSWORD_LIMIT = 1024


def create_user(connection: sqlite3.Connection, username: str, password_hash: str) -> None:
    """Insert the sole v1 account as an atomic operation."""
    result = connection.execute(
        "INSERT INTO users (username, password_hash, created_at) "
        "SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)",
        (username, password_hash, int(time.time())),
    )
    if result.rowcount != 1:
        raise ValueError("An account already exists. Use reset-password to rotate its password.")


def reset_password(connection: sqlite3.Connection, username: str, password_hash: str) -> None:
    """Update an existing password and revoke that user's sessions in one transaction."""
    user = connection.execute(
        "UPDATE users SET password_hash = ? WHERE username = ? RETURNING id",
        (password_hash, username),
    ).fetchone()
    if user is None:
        raise ValueError("Account not found.")
    connection.execute("DELETE FROM auth_sessions WHERE user_id = ?", (user["id"],))


def main() -> None:
    """Apply an operator action using a hidden interactive password prompt when needed."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local", action="store_true", help="use explicit local development")
    parser.add_argument("--db-dir", type=Path, help="existing local database directory")
    commands = parser.add_subparsers(dest="command", required=True)
    for command in ("create-user", "reset-password"):
        commands.add_parser(command).add_argument("username")
    commands.add_parser("revoke-sessions")
    args = parser.parse_args()
    if args.db_dir is not None and not args.local:
        parser.error("--db-dir requires --local")
    try:
        settings = (
            Settings.development(database_dir=args.db_dir)
            if args.local
            else Settings.from_environment()
        )
        if args.command == "revoke-sessions":
            validate_database_location(settings)
            with connect(settings.database) as connection:
                check_schema(connection)
                connection.execute("DELETE FROM auth_sessions")
            return

        username = args.username
        if not 1 <= len(username) <= USERNAME_LIMIT or username.strip() != username:
            raise ValueError("Use a username of 1–128 characters without surrounding spaces.")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            password = getpass.getpass("Password: ")
            if not 12 <= len(password) <= PASSWORD_LIMIT:
                raise ValueError("Use a password of 12–1024 characters.")
            if password != getpass.getpass("Confirm password: "):
                raise ValueError("Passwords do not match.")
        password_hash = PASSWORD_HASHER.hash(password)
        if args.command == "create-user":
            initialize_database(settings)
            with connect(settings.database) as connection:
                create_user(connection, username, password_hash)
        else:
            validate_database_location(settings)
            with connect(settings.database) as connection:
                check_schema(connection)
                reset_password(connection, username, password_hash)
    except getpass.GetPassWarning:
        parser.exit(1, "Use an interactive terminal for password entry.\n")
    except EOFError:
        parser.exit(1, "Password entry ended before confirmation.\n")
    except (ValueError, RuntimeError, OSError, sqlite3.Error) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
