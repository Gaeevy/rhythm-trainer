"""Exercise authentication through the API and operator command."""

import getpass
import hashlib
import sys
import time
from http.cookies import SimpleCookie
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from httpx import Response as HTTPResponse

from backend import accounts, auth, db
from backend.accounts import PASSWORD_HASHER, create_user, reset_password
from backend.app import create_app
from backend.auth import COOKIE_NAME, COOKIE_PATH, SESSION_SECONDS
from backend.config import RAILWAY_HEALTH_HOST, Settings
from backend.db import connect, initialize_database

pytestmark = pytest.mark.anyio

LOGIN = "/api/v1/auth/login"
LOGOUT = "/api/v1/auth/logout"
SESSION = "/api/v1/auth/session"
PASSWORD = "synthetic password"


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
def configured(tmp_path: Path) -> tuple[Path, Settings]:
    site = tmp_path / "site"
    site.mkdir()
    (site / "index.html").write_text("<html></html>")
    return site, Settings.development(database_dir=tmp_path)


async def login(
    client: AsyncClient, username: str = "owner", password: str = PASSWORD
) -> HTTPResponse:
    return await client.post(
        LOGIN,
        json={"username": username, "password": password},
        headers={"Origin": str(client.base_url).rstrip("/")},
    )


def add_owner(settings: Settings) -> None:
    initialize_database(settings)
    with connect(settings.database) as connection:
        create_user(connection, "owner", PASSWORD_HASHER.hash(PASSWORD))


async def test_login_logout_and_persistence(configured: tuple[Path, Settings]) -> None:
    site, settings = configured
    add_owner(settings)
    app = create_app(site, settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as client,
    ):
        assert (await client.get(SESSION)).status_code == 401
        result = await login(client)
        assert result.status_code == 200
        assert result.json() == {"id": 1, "username": "owner"}
        assert result.headers["cache-control"] == "no-store"
        cookie = SimpleCookie(result.headers["set-cookie"])[COOKIE_NAME]
        assert cookie["max-age"] == str(SESSION_SECONDS)
        assert cookie["path"] == COOKIE_PATH
        assert cookie["httponly"] and cookie["samesite"] == "lax"
        assert not cookie["secure"] and not cookie["domain"]
        token = cookie.value
        with connect(settings.database) as connection:
            hashed, expires = connection.execute(
                "SELECT token_hash, expires_at FROM auth_sessions"
            ).fetchone()
            password_hash = connection.execute("SELECT password_hash FROM users").fetchone()[0]
        assert hashed == hashlib.sha256(token.encode()).hexdigest()
        assert 0 < expires - int(time.time()) <= SESSION_SECONDS
        assert password_hash.startswith("$argon2id$")
    app = create_app(site, settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as client,
    ):
        client.cookies.set(COOKIE_NAME, token, path=COOKIE_PATH)
        assert (await client.get(SESSION)).json() == result.json()
        logout = await client.post(LOGOUT, headers={"Origin": settings.origin})
        assert logout.status_code == 204
        assert SimpleCookie(logout.headers["set-cookie"])[COOKIE_NAME]["max-age"] == "0"
        assert (await client.get(SESSION)).status_code == 401
        assert (await client.post(LOGOUT, headers={"Origin": settings.origin})).status_code == 204


async def test_production_cookie_and_probe(
    configured: tuple[Path, Settings], monkeypatch: pytest.MonkeyPatch
) -> None:
    site, local = configured
    monkeypatch.setenv("RHYTHM_TRAINER_SITE_DIR", str(site))
    monkeypatch.setenv("RAILWAY_VOLUME_MOUNT_PATH", str(local.database_dir))
    monkeypatch.setenv("RHYTHM_TRAINER_ORIGIN", "https://trainer.example")
    settings = Settings.from_environment()
    monkeypatch.setattr(db, "is_mount", lambda path: path == settings.database_dir)
    add_owner(settings)
    app = create_app()
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as client,
    ):
        cookie = SimpleCookie((await login(client)).headers["set-cookie"])[COOKIE_NAME]
        assert cookie["secure"] and not cookie["domain"]
        assert (await client.get(SESSION)).status_code == 200
        assert (
            await client.get("/healthz", headers={"Host": RAILWAY_HEALTH_HOST})
        ).status_code == 200
        assert (await client.get(SESSION, headers={"Host": RAILWAY_HEALTH_HOST})).status_code == 400
        assert (await client.post(LOGOUT, headers={"Origin": settings.origin})).status_code == 204


async def test_host_and_origin_checked_before_mutation(configured: tuple[Path, Settings]) -> None:
    site, settings = configured
    add_owner(settings)
    app = create_app(site, settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as client,
    ):
        for headers in (
            {},
            {"Origin": "https://other.example"},
            {"Origin": "null"},
            {"Origin": "http://127.0.0.1:8000"},
            {"Origin": "http://127.0.0.1:8001"},
        ):
            result = await client.post(
                LOGIN, json={"username": "owner", "password": PASSWORD}, headers=headers
            )
            assert result.status_code == 403
            assert result.headers["cache-control"] == "no-store"
        assert (
            await client.post(
                LOGIN, headers=[("Origin", settings.origin), ("Origin", "https://other.example")]
            )
        ).status_code == 403
        assert (await client.get(SESSION, headers={"Host": "other.example"})).status_code == 400
        assert (await login(client)).status_code == 200
        assert (
            await client.post(LOGOUT, headers={"Origin": "https://other.example"})
        ).status_code == 403
        assert (await client.get(SESSION)).status_code == 200
        assert (await client.get("/healthz", headers={"Host": "127.0.0.1:8000"})).status_code == 200


async def test_invalid_credentials_and_rate_limit(
    configured: tuple[Path, Settings], monkeypatch: pytest.MonkeyPatch
) -> None:
    site, settings = configured
    add_owner(settings)
    monkeypatch.setattr(auth, "monotonic", lambda: 10.0)
    app = create_app(site, settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as client,
    ):
        unknown = await login(client, "unknown", "wrong")
        wrong = await login(client, "owner", "wrong")
        assert unknown.status_code == wrong.status_code == 401
        assert unknown.json() == wrong.json() == {"detail": "Invalid username or password."}
        assert "set-cookie" not in wrong.headers
        for _ in range(auth.LOGIN_PER_PEER - 2):
            assert (await login(client, "owner", "wrong")).status_code == 401
        limited = await login(client)
        assert limited.status_code == 429
        assert int(limited.headers["Retry-After"]) >= 1
        monkeypatch.setattr(auth, "monotonic", lambda: 10.0 + auth.LOGIN_WINDOW_SECONDS)
        assert (await login(client)).status_code == 200


async def test_global_rate_limit(
    configured: tuple[Path, Settings], monkeypatch: pytest.MonkeyPatch
) -> None:
    site, settings = configured
    monkeypatch.setattr(auth, "LOGIN_TOTAL", 2)
    app = create_app(site, settings=settings)
    async with app.router.lifespan_context(app):
        for index in range(3):
            transport = ASGITransport(app=app, client=(f"192.0.2.{index + 1}", 5000))
            async with AsyncClient(transport=transport, base_url=settings.origin) as client:
                response = await client.post(LOGIN, headers={"Origin": settings.origin})
                assert response.status_code == (415 if index < 2 else 429)


async def test_bad_request_does_not_echo_credentials(configured: tuple[Path, Settings]) -> None:
    site, settings = configured
    app = create_app(site, settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as client,
    ):
        headers = {"Origin": settings.origin, "Content-Type": "application/json"}
        response = await client.post(
            LOGIN, content='{"password":"synthetic secret"}', headers=headers
        )
        assert response.status_code == 422
        assert "synthetic secret" not in response.text
        assert (await client.post(LOGIN, content=b"x" * 8193, headers=headers)).status_code == 413


async def test_two_users_expiry_and_operator_revocation(configured: tuple[Path, Settings]) -> None:
    site, settings = configured
    add_owner(settings)
    with connect(settings.database) as connection:
        connection.execute(
            "INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, 0)",
            ("second", PASSWORD_HASHER.hash(PASSWORD)),
        )
    app = create_app(site, settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as owner,
        AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as second,
    ):
        owner_login = await login(owner)
        second_login = await login(second, "second")
        assert (
            (await owner.get(SESSION)).json()
            == owner_login.json()
            == {"id": 1, "username": "owner"}
        )
        assert (
            (await second.get(SESSION)).json()
            == second_login.json()
            == {"id": 2, "username": "second"}
        )
        with connect(settings.database) as connection:
            connection.execute("UPDATE auth_sessions SET expires_at = 0 WHERE user_id = 1")
        assert (await owner.get(SESSION)).status_code == 401
        assert (await second.get(SESSION)).status_code == 200
        assert (await login(owner)).status_code == 200
        with connect(settings.database) as connection:
            reset_password(connection, "owner", PASSWORD_HASHER.hash("replacement password"))
        assert (await owner.get(SESSION)).status_code == 401
        assert (await second.get(SESSION)).status_code == 200
        assert (await login(owner)).status_code == 401
        assert (await login(owner, password="replacement password")).status_code == 200


async def test_operator_command_create_reset_and_revoke(
    configured: tuple[Path, Settings], monkeypatch: pytest.MonkeyPatch
) -> None:
    site, settings = configured

    def run(*arguments: str, password: str = PASSWORD) -> None:
        monkeypatch.setattr(getpass, "getpass", lambda _: password)
        monkeypatch.setattr(
            sys, "argv", ["accounts", "--local", "--db-dir", str(settings.database_dir), *arguments]
        )
        accounts.main()

    run("create-user", "owner")
    with pytest.raises(SystemExit) as duplicate:
        run("create-user", "second")
    assert duplicate.value.code == 1
    app = create_app(site, settings=settings)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url=settings.origin) as client,
    ):
        assert (await login(client)).status_code == 200
        run("reset-password", "owner", password="replacement password")
        assert (await client.get(SESSION)).status_code == 401
        assert (await login(client, password="replacement password")).status_code == 200
        run("revoke-sessions")
        assert (await client.get(SESSION)).status_code == 401
