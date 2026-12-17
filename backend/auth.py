"""Authenticate the operator-created account and manage opaque cookie sessions."""

import hashlib
import secrets
import time
from pathlib import Path
from threading import Lock, Semaphore
from time import monotonic
from typing import Annotated

from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, ValidationError
from starlette.concurrency import run_in_threadpool

from backend.accounts import PASSWORD_HASHER, PASSWORD_LIMIT, USERNAME_LIMIT
from backend.config import Settings
from backend.db import connect

COOKIE_NAME = "rhythm_trainer_session"
COOKIE_PATH = "/api/v1"
SESSION_SECONDS = 30 * 24 * 60 * 60
LOGIN_BODY_LIMIT = 8192
LOGIN_WINDOW_SECONDS = 60
LOGIN_PER_PEER = 5
LOGIN_TOTAL = 20


class Credentials(BaseModel):
    """Bound the credential fields before password verification."""

    username: str = Field(min_length=1, max_length=USERNAME_LIMIT)
    password: str = Field(min_length=1, max_length=PASSWORD_LIMIT)


class User(BaseModel):
    """The authenticated account identity safe to return to the browser."""

    id: int
    username: str


class LoginLimit:
    """Bound attempts per peer and across the single application process."""

    def __init__(self) -> None:
        self.lock = Lock()
        self.until = 0.0
        self.total = 0
        self.peers: dict[str, int] = {}

    def check(self, peer: str) -> None:
        """Reserve an attempt or report the time until the window resets."""
        with self.lock:
            now = monotonic()
            if now >= self.until:
                self.until = now + LOGIN_WINDOW_SECONDS
                self.total = 0
                self.peers.clear()
            attempts = self.peers.get(peer, 0)
            if attempts >= LOGIN_PER_PEER or self.total >= LOGIN_TOTAL:
                raise HTTPException(
                    429,
                    "Too many sign-in attempts.",
                    headers={"Retry-After": str(int(self.until - now) + 1)},
                )
            self.peers[peer] = attempts + 1
            self.total += 1


def token_hash(token: str) -> str:
    """Hash a session token before any database lookup or write."""
    return hashlib.sha256(token.encode()).hexdigest()


def require_user(request: Request) -> User:
    """Resolve the current cookie to an unexpired authenticated account."""
    token = request.cookies.get(COOKIE_NAME)
    if token:
        with connect(request.app.state.settings.database) as connection:
            user = connection.execute(
                "SELECT users.id, users.username FROM auth_sessions JOIN users "
                "ON users.id = auth_sessions.user_id WHERE token_hash = ? AND expires_at > ?",
                (token_hash(token), int(time.time())),
            ).fetchone()
        if user is not None:
            expected = request.headers.getlist("X-Rhythm-Trainer-User")
            if expected and expected != [str(user["id"])]:
                raise HTTPException(401, "The signed-in account changed.")
            return User(id=user["id"], username=user["username"])
    raise HTTPException(401, "Sign-in required.")


def sign_in(
    database: Path, credentials: Credentials, dummy_hash: str, previous_token: str | None
) -> tuple[User, str]:
    """Check credentials and commit a new session before returning a token."""
    with connect(database) as connection:
        user = connection.execute(
            "SELECT id, username, password_hash FROM users WHERE username = ?",
            (credentials.username,),
        ).fetchone()
    password_hash = user["password_hash"] if user is not None else dummy_hash
    try:
        PASSWORD_HASHER.verify(password_hash, credentials.password)
    except VerificationError, InvalidHashError:
        raise HTTPException(401, "Invalid username or password.") from None
    if user is None:
        raise HTTPException(401, "Invalid username or password.")

    token = secrets.token_urlsafe(32)
    now = int(time.time())
    with connect(database) as connection:
        # A concurrent password reset must not let an old password create a new session.
        result = connection.execute(
            "INSERT INTO auth_sessions (token_hash, user_id, expires_at) "
            "SELECT ?, id, ? FROM users WHERE id = ? AND password_hash = ?",
            (token_hash(token), now + SESSION_SECONDS, user["id"], password_hash),
        )
        if result.rowcount != 1:
            raise HTTPException(401, "Invalid username or password.")
        connection.execute("DELETE FROM auth_sessions WHERE expires_at <= ?", (now,))
        if previous_token:
            connection.execute(
                "DELETE FROM auth_sessions WHERE token_hash = ?", (token_hash(previous_token),)
            )
    return User(id=user["id"], username=user["username"]), token


async def read_credentials(request: Request) -> Credentials:
    """Read bounded JSON without returning submitted credential values in errors."""
    media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media_type != "application/json":
        raise HTTPException(415, "Send credentials as JSON.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > LOGIN_BODY_LIMIT:
            raise HTTPException(413, "Sign-in request is too large.")
        body.extend(chunk)
    try:
        return Credentials.model_validate_json(body)
    except ValidationError:
        raise HTTPException(422, "Invalid sign-in request.") from None


def auth_routes(settings: Settings) -> APIRouter:
    """Create auth routes with limits scoped to this application instance."""
    router = APIRouter(prefix="/v1/auth")
    limits = LoginLimit()
    verifications = Semaphore(2)
    dummy_hash = PASSWORD_HASHER.hash(secrets.token_urlsafe(32))

    @router.get("/session")
    def session(user: Annotated[User, Depends(require_user)]) -> User:
        return user

    @router.post("/login")
    async def login(request: Request, response: Response) -> User:
        limits.check(request.client.host if request.client else "")
        credentials = await read_credentials(request)
        if not verifications.acquire(blocking=False):
            raise HTTPException(429, "Sign-in is busy.", headers={"Retry-After": "1"})
        try:
            user, token = await run_in_threadpool(
                sign_in,
                settings.database,
                credentials,
                dummy_hash,
                request.cookies.get(COOKIE_NAME),
            )
        finally:
            verifications.release()
        response.set_cookie(
            COOKIE_NAME,
            token,
            max_age=SESSION_SECONDS,
            path=COOKIE_PATH,
            secure=not settings.local,
            httponly=True,
            samesite="lax",
        )
        return user

    @router.post("/logout", status_code=204)
    def logout(request: Request, response: Response) -> None:
        token = request.cookies.get(COOKIE_NAME)
        if token:
            with connect(settings.database) as connection:
                connection.execute(
                    "DELETE FROM auth_sessions WHERE token_hash = ?", (token_hash(token),)
                )
        response.delete_cookie(
            COOKIE_NAME, path=COOKIE_PATH, secure=not settings.local, httponly=True, samesite="lax"
        )

    return router
