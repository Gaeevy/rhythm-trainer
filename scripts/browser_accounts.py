"""Seed disposable browser-test accounts into an empty local database."""

import argparse
import json
import secrets
import time
from pathlib import Path

from backend.accounts import PASSWORD_HASHER
from backend.auth import SESSION_SECONDS, token_hash
from backend.config import Settings
from backend.db import connect


def main() -> None:
    """Create unique credentials for isolated browser contexts."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database_dir", type=Path)
    args = parser.parse_args()
    settings = Settings.development(database_dir=args.database_dir)
    password = secrets.token_urlsafe(24)
    password_hash = PASSWORD_HASHER.hash(password)
    now = int(time.time())
    accounts = []
    with connect(settings.database) as connection:
        connection.execute("BEGIN IMMEDIATE")
        if connection.execute("SELECT id FROM users LIMIT 1").fetchone():
            raise SystemExit("Browser checks require a fresh disposable local database.")
        for index in range(32):
            username = f"browser-test-{index}"
            user_id = connection.execute(
                "INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)",
                (username, password_hash, now),
            ).lastrowid
            token = secrets.token_urlsafe(32)
            connection.execute(
                "INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
                (token_hash(token), user_id, now + SESSION_SECONDS),
            )
            accounts.append(
                {"id": user_id, "username": username, "password": password, "token": token}
            )
    print(json.dumps(accounts))


if __name__ == "__main__":
    main()
