"""Manage lessons on a running Rhythm Trainer service."""

import argparse
import getpass
import json
import re
import warnings
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

import httpx

API = "/api/v1/lessons"


def lesson_request(
    client: httpx.Client | httpx.AsyncClient, command: str, argument: str | None
) -> httpx.Request:
    """Prepare a catalog request without rewriting the submitted lesson JSON."""
    if command in ("list", "export"):
        return client.build_request("GET", API if command == "list" else f"{API}/export/all")
    if not argument:
        raise ValueError("Supply a lesson file or ID.")
    if command in ("add", "update"):
        body = Path(argument).read_bytes()
        lesson = json.loads(body)
        if not isinstance(lesson, dict) or not isinstance(lesson.get("id"), str):
            raise ValueError("Expected a JSON lesson with an ID.")
        argument = lesson["id"]
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", argument):
        raise ValueError("Invalid lesson ID.")
    path = f"{API}/{argument}"
    if command == "get":
        return client.build_request("GET", path)
    if command in ("archive", "restore"):
        return client.build_request("PATCH", path, json={"archived": command == "archive"})
    if command not in ("add", "update"):
        raise ValueError("Unknown command.")
    return client.build_request(
        "POST" if command == "add" else "PUT",
        API if command == "add" else path,
        content=body,
        headers={"Content-Type": "application/json"},
    )


@contextmanager
def authenticated_client(origin_url: str, username: str) -> Iterator[httpx.Client]:
    """Log in for one command and close the remote session on exit."""
    origin = urlsplit(origin_url)
    local = origin.scheme == "http" and origin.hostname in ("localhost", "127.0.0.1")
    if (
        (not local and origin.scheme != "https")
        or not origin.hostname
        or origin.username is not None
        or origin_url != f"{origin.scheme}://{origin.netloc}"
    ):
        raise ValueError("Use an HTTPS origin or local HTTP without a path or credentials.")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        password = getpass.getpass("Password: ")
    with httpx.Client(base_url=origin_url, headers={"Origin": origin_url}, timeout=15) as client:
        client.post(
            "/api/v1/auth/login", json={"username": username, "password": password}
        ).raise_for_status()
        try:
            yield client
        finally:
            client.post("/api/v1/auth/logout").raise_for_status()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="http://localhost:8000")
    parser.add_argument("--user", required=True)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("list", "export"):
        commands.add_parser(name)
    for name in ("add", "update", "get", "archive", "restore"):
        commands.add_parser(name).add_argument(
            "argument", metavar="FILE" if name in ("add", "update") else "ID"
        )
    args = parser.parse_args()
    try:
        with authenticated_client(args.origin, args.user) as client:
            request = lesson_request(client, args.command, getattr(args, "argument", None))
            response = client.send(request)
            response.raise_for_status()
            if response.content:
                print(json.dumps(response.json(), ensure_ascii=False, indent=2))
    except httpx.HTTPStatusError as error:
        parser.exit(1, f"HTTP {error.response.status_code} {error.response.text[:500]}\n")
    except (OSError, EOFError, ValueError, getpass.GetPassWarning, httpx.HTTPError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
