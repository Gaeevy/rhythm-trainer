"""Read and append authenticated practice history without rewriting saved records."""

import json
import re
import sqlite3
import time
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool

from backend.auth import User, require_user
from backend.db import connect
from backend.history_contract import (
    decode_json,
    encode_json,
    invalid_field,
    normalize_stability,
    same_json,
    valid_count,
)

RECORD_LIMIT = 128 * 1024
IMPORT_LIMIT = 16 * 1024 * 1024
IMPORT_RECORDS = 5000
PAGE_SIZE = 25
MAX_PAGE_SIZE = 100
MAX_ROW_ID = 2**63 - 1
CURSOR_PATTERN = re.compile(r"[0-9]{1,19}(?::[0-9]{1,19})?")
CurrentUser = Annotated[User, Depends(require_user)]


@dataclass
class SessionRecord:
    """Keep the saved JSON separate from the comparison-only normalization."""

    session_id: str
    ended_at: int
    payload: str
    comparable: dict[str, Any]


async def read_body(request: Request, limit: int) -> bytearray:
    """Read a bounded UTF-8 JSON request body, including streamed requests."""
    media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media_type != "application/json":
        raise HTTPException(415, "Send practice history as JSON.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > limit:
            raise HTTPException(413, "Practice history request is too large.")
        body.extend(chunk)
    return body


def prepare_records(body: bytearray, *, importing: bool) -> list[SessionRecord]:
    """Validate every record before a write transaction starts."""
    try:
        submitted = decode_json(body.decode("utf-8-sig"))
    except ValueError, ArithmeticError, RecursionError:
        raise HTTPException(422, "Practice history is not valid JSON.") from None
    if importing:
        if (
            not isinstance(submitted, dict)
            or not valid_count(submitted.get("version"), 1, 1)
            or not isinstance(submitted.get("sessions"), list)
        ):
            raise HTTPException(422, "Expected a v1 practice history envelope.")
        submitted = submitted["sessions"]
        if len(submitted) > IMPORT_RECORDS:
            raise HTTPException(413, "Too many records in the import.")
    else:
        submitted = [submitted]

    records = []
    errors = []
    for index, session in enumerate(submitted, start=1):
        field = invalid_field(session)
        if field is not None:
            errors.append({"record": index, "field": field})
            continue
        try:
            payload = encode_json(session)
        except ValueError:
            errors.append({"record": index, "field": "session"})
            continue
        if len(payload) > RECORD_LIMIT:
            raise HTTPException(413, {"record": index, "message": "Practice session is too large."})
        normalize_stability(session)
        records.append(SessionRecord(session["id"], int(session["endedAt"]), payload, session))
    if errors:
        raise HTTPException(422, {"invalid": errors})
    return records


def append_records(database: Path, user_id: int, records: list[SessionRecord]) -> dict[str, int]:
    """Commit valid records together, or roll back all changes on any conflict."""
    inserted = identical = 0
    conflicts = []
    with connect(database) as connection:
        connection.execute("BEGIN IMMEDIATE")
        received_at = int(time.time())
        for index, record in enumerate(records, start=1):
            saved = connection.execute(
                "SELECT payload_json FROM practice_sessions WHERE user_id = ? AND session_id = ?",
                (user_id, record.session_id),
            ).fetchone()
            if saved is not None:
                comparable = decode_json(saved["payload_json"])
                normalize_stability(comparable)
                if same_json(comparable, record.comparable):
                    identical += 1
                else:
                    conflicts.append({"record": index, "id": record.session_id})
                continue
            connection.execute(
                "INSERT INTO practice_sessions "
                "(user_id, session_id, ended_at_ms, received_at, payload_json) VALUES (?, ?, ?, ?, ?)",
                (user_id, record.session_id, record.ended_at, received_at, record.payload),
            )
            inserted += 1
        if conflicts:
            raise HTTPException(409, {"conflicts": conflicts})
    return {"inserted": inserted, "identical": identical}


def store_history(
    database: Path, user_id: int, body: bytearray, *, importing: bool
) -> dict[str, int]:
    records = prepare_records(body, importing=importing)
    return append_records(database, user_id, records)


def parse_cursor(cursor: str | None) -> tuple[int, int | None]:
    """Read the last row and the optional upper bound of a pull in progress."""
    if cursor is None:
        return 0, None
    if CURSOR_PATTERN.fullmatch(cursor):
        after, _, bound = cursor.partition(":")
        row_id = int(after)
        through = int(bound) if bound else None
        if row_id <= MAX_ROW_ID and (through is None or row_id < through <= MAX_ROW_ID):
            return row_id, through
    raise HTTPException(422, "Invalid practice history cursor.")


def high_water_mark(connection: sqlite3.Connection, user_id: int) -> int:
    return connection.execute(
        "SELECT coalesce(max(row_id), 0) FROM practice_sessions WHERE user_id = ?", (user_id,)
    ).fetchone()[0]


def session_rows(
    connection: sqlite3.Connection, user_id: int, after: int, through: int, limit: int
) -> list[sqlite3.Row]:
    return connection.execute(
        "SELECT row_id, payload_json FROM practice_sessions "
        "WHERE user_id = ? AND row_id > ? AND row_id <= ? ORDER BY row_id LIMIT ?",
        (user_id, after, through, limit),
    ).fetchall()


def export_chunks(database: Path, user_id: int, through: int) -> Iterator[str]:
    """Stream an append-only snapshot in bounded batches without holding a read lock."""
    yield '{"version":1,"sessions":['
    after = 0
    while after < through:
        with connect(database) as connection:
            rows = session_rows(connection, user_id, after, through, PAGE_SIZE)
        if not rows:
            break
        yield ("," if after else "") + ",".join(row["payload_json"] for row in rows)
        after = rows[-1]["row_id"]
    yield "]}"


def history_routes(database: Path) -> APIRouter:
    """Create the authenticated v1 append, import, page and export routes."""
    router = APIRouter(prefix="/v1")

    @router.post("/practice-sessions", status_code=201)
    async def add_session(request: Request, user: CurrentUser) -> JSONResponse:
        body = await read_body(request, RECORD_LIMIT)
        result = await run_in_threadpool(store_history, database, user.id, body, importing=False)
        return JSONResponse(result, status_code=201 if result["inserted"] else 200)

    @router.post("/practice-history/import")
    async def import_history(request: Request, user: CurrentUser) -> dict[str, int]:
        body = await read_body(request, IMPORT_LIMIT)
        return await run_in_threadpool(store_history, database, user.id, body, importing=True)

    @router.get("/practice-sessions")
    def list_sessions(
        user: CurrentUser,
        cursor: Annotated[str | None, Query(max_length=39)] = None,
        limit: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = PAGE_SIZE,
    ) -> Response:
        after, through = parse_cursor(cursor)
        with connect(database) as connection:
            if through is None:
                through = high_water_mark(connection, user.id)
            rows = session_rows(connection, user.id, after, through, limit + 1)
        has_more = len(rows) > limit
        rows = rows[:limit]
        last = rows[-1]["row_id"] if rows else after
        next_cursor = f"{last}:{through}" if has_more else str(last)
        payloads = ",".join(row["payload_json"] for row in rows)
        # Embed stored JSON directly so that paging and exports preserve numeric values.
        return Response(
            f'{{"cursor":{json.dumps(next_cursor)},"hasMore":{json.dumps(has_more)},'
            f'"sessions":[{payloads}]}}',
            media_type="application/json",
        )

    @router.get("/practice-history/export")
    def export_history(user: CurrentUser) -> StreamingResponse:
        with connect(database) as connection:
            through = high_water_mark(connection, user.id)
        return StreamingResponse(
            export_chunks(database, user.id, through),
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="practice-history.json"'},
        )

    return router
