"""Rehearse release and recovery with a disposable Docker database."""

import argparse
import json
import re
import secrets
import shutil
import subprocess
import time
from collections.abc import Iterator
from contextlib import contextmanager
from http.cookies import SimpleCookie
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx

from backend.config import DATABASE_NAME
from backend.history_contract import decode_json, same_json

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "test/fixtures/practice-history-v1.json"
ORIGIN = "https://rhythm-trainer.test"
HOST = "rhythm-trainer.test"
PORT = "8127"
PYTHON = "/app/.venv/bin/python"
VOLUME = "/data"


def docker(*args: str, stdin: str | None = None) -> str:
    """Run Docker and return its stdout."""
    return subprocess.check_output(["docker", *args], input=stdin, text=True).strip()


def settings(data: Path) -> list[str]:
    """Match the Railway environment and mount a synthetic volume."""
    return [
        "--env",
        f"RHYTHM_TRAINER_ORIGIN={ORIGIN}",
        "--env",
        f"RAILWAY_VOLUME_MOUNT_PATH={VOLUME}",
        "--env",
        f"PORT={PORT}",
        "--mount",
        f"type=bind,source={data},target={VOLUME}",
    ]


@contextmanager
def connect_service(container: str) -> Iterator[httpx.Client]:
    """Open a fresh HTTP connection to the container's current loopback port."""
    address = docker("port", container, PORT)
    with httpx.Client(
        base_url=f"http://{address}", headers={"Host": HOST}, trust_env=False
    ) as client:
        ready(client)
        yield client


@contextmanager
def service(image: str, data: Path) -> Iterator[tuple[str, httpx.Client]]:
    """Run a single container on a loopback port and collect logs on failure."""
    container = docker("run", "-d", *settings(data), "-p", f"127.0.0.1::{PORT}", image)
    try:
        with connect_service(container) as client:
            yield container, client
    except Exception:
        subprocess.run(["docker", "logs", "--tail", "40", container], check=False)
        raise
    finally:
        docker("rm", "-f", container)


def ready(client: httpx.Client) -> None:
    """Wait for the Railway health host to receive a ready response."""
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        try:
            response = client.get("/healthz", headers={"Host": "healthcheck.railway.app"})
            if response.status_code == 200 and response.json() == {"status": "ok"}:
                assert response.headers["cache-control"] == "no-store"
                return
        except httpx.TransportError:
            pass
        time.sleep(0.25)
    raise RuntimeError("The container did not become ready.")


def static_checks(client: httpx.Client) -> None:
    """Check production host restrictions, static assets and API routing."""
    shell = client.get("/")
    assert shell.status_code == 200 and shell.headers["cache-control"] == "no-cache"
    assert "<main inert>" in shell.text
    runtime = re.search(r'<base href="\./(runtime/[a-f0-9]{16}/)">', shell.text)
    assert runtime
    for path, mime in (("src/app.js", "javascript"), ("assets/drums/snare.wav", "audio/")):
        asset = client.get("/" + runtime[1] + path)
        assert asset.status_code == 200 and mime in asset.headers["content-type"]
        assert asset.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert client.get("/missing.js").status_code == 404
    api = client.get("/api/v1/missing")
    assert api.status_code == 404 and api.json() == {"detail": "Not Found"}
    assert api.headers["cache-control"] == "no-store"
    assert client.get("/", headers={"Host": "healthcheck.railway.app"}).status_code == 400
    assert (
        client.get("/", headers={"Host": "wrong.test", "X-Forwarded-Host": HOST}).status_code == 400
    )
    assert (
        client.post("/api/v1/auth/logout", headers={"Origin": "https://wrong.test"}).status_code
        == 403
    )


def sign_in(client: httpx.Client, password: str) -> str:
    """Send the browser's canonical HTTPS origin and check its session cookie."""
    response = client.post(
        "/api/v1/auth/login",
        headers={"Origin": ORIGIN},
        json={"username": "rehearsal", "password": password},
    )
    assert response.status_code == 200
    cookie = SimpleCookie(response.headers["set-cookie"])["rhythm_trainer_session"]
    assert cookie["secure"] and cookie["httponly"] and cookie["samesite"].lower() == "lax"
    assert cookie["path"] == "/api/v1"
    # This loopback harness speaks HTTP. Railway terminates HTTPS before Uvicorn.
    return f"{cookie.key}={cookie.value}"


def export(client: httpx.Client, cookie: str) -> httpx.Response:
    """Fetch the complete private export through the container."""
    return client.get("/api/v1/practice-history/export", headers={"Cookie": cookie})


def compare_export(response: httpx.Response, fixture: bytes, path: Path) -> None:
    """Compare exact JSON numbers and run the frontend progression report."""
    assert response.status_code == 200
    assert same_json(decode_json(response.content), decode_json(fixture))
    path.write_bytes(response.content)
    subprocess.run(
        ["node", "scripts/history-parity.mjs", "--compare", str(path), str(FIXTURE)],
        check=True,
        cwd=ROOT,
        stdout=subprocess.DEVNULL,
    )


def rehearse(image: str, scratch: Path) -> None:
    """Start, restart, snapshot and restore the image from a portable copy."""
    source, restored = scratch / "source", scratch / "restored"
    source.mkdir()
    restored.mkdir()
    fixture = FIXTURE.read_bytes()
    password = secrets.token_urlsafe(24)
    with service(image, source) as (container, client):
        static_checks(client)
        docker(
            "exec",
            "-i",
            container,
            PYTHON,
            "-c",
            "import sys; from backend.accounts import create_user, PASSWORD_HASHER;"
            "from backend.config import Settings; from backend.db import connect;"
            "\nwith connect(Settings.from_environment().database) as db:"
            "\n    create_user(db, 'rehearsal', PASSWORD_HASHER.hash(sys.stdin.read()))",
            stdin=password,
        )
        cookie = sign_in(client, password)
        headers = {"Cookie": cookie, "Origin": ORIGIN, "Content-Type": "application/json"}
        lessons = "/api/v1/lessons"
        assert client.get(lessons, headers=headers).json() == []
        sample = json.loads((ROOT / "test/fixtures/lessons/dynamics.json").read_text())
        sample.update(id="container-test", group="Container")
        assert client.post(lessons, headers=headers, json=sample).status_code == 201
        endpoint = "/api/v1/practice-history/import"
        uploaded = client.post(endpoint, headers=headers, content=fixture)
        assert uploaded.status_code == 200 and uploaded.json() == {"inserted": 4, "identical": 0}
        repeated = client.post(endpoint, headers=headers, content=fixture)
        assert repeated.status_code == 200 and repeated.json() == {"inserted": 0, "identical": 4}
        compare_export(export(client, cookie), fixture, scratch / "before.json")
        docker("restart", container)
        with connect_service(container) as restarted_client:
            assert (
                restarted_client.get(f"{lessons}/container-test", headers=headers).json() == sample
            )
            compare_export(export(restarted_client, cookie), fixture, scratch / "restarted.json")

        # Snapshot while serving traffic and export it to a new, empty volume.
        snapshot_at = time.monotonic()
        docker(
            "exec",
            container,
            PYTHON,
            "-m",
            "backend.backup",
            "snapshot",
            f"{VOLUME}/{DATABASE_NAME}",
            "/tmp/rehearsal.sqlite3",
        )
        docker("cp", f"{container}:/tmp/rehearsal.sqlite3", str(scratch / "rehearsal.sqlite3"))
    restore_started = time.monotonic()
    shutil.copyfile(scratch / "rehearsal.sqlite3", restored / DATABASE_NAME)
    docker(
        "run",
        "--rm",
        *settings(restored),
        "--entrypoint",
        PYTHON,
        image,
        "-m",
        "backend.backup",
        "verify",
        f"{VOLUME}/{DATABASE_NAME}",
    )
    docker(
        "run",
        "--rm",
        *settings(restored),
        "--entrypoint",
        PYTHON,
        image,
        "-m",
        "backend.accounts",
        "revoke-sessions",
    )
    with service(image, restored) as (_, client):
        assert export(client, cookie).status_code == 401
        compare_export(
            export(client, sign_in(client, password)), fixture, scratch / "restored.json"
        )
        restored_at = time.monotonic()
        for attempt in range(6):
            rejected = client.post(
                "/api/v1/auth/login",
                headers={"Origin": ORIGIN, "X-Forwarded-For": f"192.0.2.{attempt + 1}"},
                json={"username": "rehearsal", "password": "incorrect-password"},
            )
            # The prior successful sign-in counts toward the limit for this peer.
            assert rejected.status_code == (401 if attempt < 4 else 429)

    failed = subprocess.run(
        [
            "docker",
            "run",
            "--rm",
            "-e",
            f"RHYTHM_TRAINER_ORIGIN={ORIGIN}",
            "-e",
            "RAILWAY_VOLUME_MOUNT_PATH=/tmp",
            image,
        ],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert failed.returncode != 0 and "production volume is not mounted" in failed.stderr
    print(
        "Container health, static assets, restart, snapshot, restored history and progression verified."
    )
    print(
        f"Backup age at restore start {restore_started - snapshot_at:.1f} s, "
        f"restore and verification {restored_at - restore_started:.1f} s, "
        "unreconciled records 0."
    )


def main() -> None:
    """Run the image smoke test without touching any existing database."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image")
    args = parser.parse_args()
    with TemporaryDirectory(prefix="rhythm-container-") as directory:
        rehearse(args.image, Path(directory).resolve())


if __name__ == "__main__":
    main()
