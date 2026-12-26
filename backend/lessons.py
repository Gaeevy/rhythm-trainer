"""Store the shared catalog and validate owner edits with the packaged browser parser."""

import hashlib
import json
import sqlite3
import subprocess
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from starlette.concurrency import run_in_threadpool

from backend.auth import User, require_user
from backend.db import connect
from backend.history_contract import decode_json
from scripts.site import assessment_revision, catalog_entries, catalog_entry

VALIDATOR = Path(__file__).resolve().parents[1] / "scripts/validate-lesson.mjs"
LESSON_LIMIT = 256 * 1024


def require_owner(user: Annotated[User, Depends(require_user)]) -> None:
    """Only the original, operator-provisioned account can edit shared lessons."""
    if user.id != 1:
        raise HTTPException(403, "Only the owner can edit lessons.")


def store(connection: sqlite3.Connection, lesson: dict, entry: dict, *, replace: bool) -> None:
    payload = json.dumps(lesson, separators=(",", ":"), ensure_ascii=False)
    values = (
        entry["group"],
        entry.get("order"),
        entry["path"],
        assessment_revision(lesson),
        hashlib.sha256(payload.encode()).hexdigest(),
        payload,
        entry["id"],
    )
    if replace:
        result = connection.execute(
            "UPDATE lessons SET folder=?, position=?, path=?, revision=?, content_hash=?, "
            "payload_json=? WHERE id=?",
            values,
        )
        if not result.rowcount:
            raise HTTPException(404, "Unknown lesson.")
    else:
        connection.execute(
            "INSERT INTO lessons (folder, position, path, revision, content_hash, payload_json, id) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            values,
        )


def seed_lessons(database: Path, runtime: Path) -> None:
    """Import the packaged catalog once, including the original locations of MIDI clips."""
    with connect(database) as connection:
        connection.execute("BEGIN IMMEDIATE")
        if connection.execute("SELECT 1 FROM lessons LIMIT 1").fetchone():
            return
        for index, entry in enumerate(catalog_entries(runtime), 1):
            lesson = json.loads((runtime / "lessons" / entry["path"]).read_text())
            entry.setdefault("order", index)
            store(connection, lesson, entry, replace=False)


async def read_object(request: Request) -> dict:
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Send JSON.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > LESSON_LIMIT:
            raise HTTPException(413, "Lesson exceeds 256 KiB.")
        body.extend(chunk)
    try:
        value = decode_json(body.decode("utf-8-sig"))
        if not isinstance(value, dict):
            raise ValueError
        json.dumps(value, ensure_ascii=False).encode()
    except ValueError, TypeError, RecursionError, ArithmeticError:
        raise HTTPException(422, "Expected a JSON object with integer numbers.") from None
    return value


def validate(lesson: dict, runtime: Path) -> None:
    """Run the same notation, backing and tick checks as a browser load."""
    if lesson.get("version") != 3:
        raise HTTPException(422, "Use lesson version 3.")
    try:
        result = subprocess.run(
            ["node", str(VALIDATOR), str(runtime / "src/lesson.js")],
            input=json.dumps(lesson),
            capture_output=True,
            text=True,
            timeout=5,
        )
    except OSError, subprocess.TimeoutExpired:
        raise HTTPException(503, "Lesson validation unavailable.") from None
    if result.returncode:
        if result.stdout:
            raise HTTPException(422, result.stdout)
        raise HTTPException(503, "Lesson validation unavailable.")
    if any("\x00" in lesson[key] for key in ("title", "group")) or "\\" in lesson["group"]:
        raise HTTPException(422, "Invalid lesson title or folder.")


def write_lesson(database: Path, runtime: Path, lesson: dict, lesson_id: str | None) -> None:
    validate(lesson, runtime)
    if lesson_id is not None and lesson["id"] != lesson_id:
        raise HTTPException(422, "Lesson ID must match the URL.")
    with connect(database) as connection:
        connection.execute("BEGIN IMMEDIATE")
        path = Path(lesson["group"]) / (lesson["id"] + ".json")
        if lesson_id is not None:
            current = connection.execute(
                "SELECT path FROM lessons WHERE id=?", (lesson_id,)
            ).fetchone()
            if current is None:
                raise HTTPException(404, "Unknown lesson.")
            path = Path(current["path"])
        midi = lesson.get("backing", {}).get("midi")
        if midi and not (runtime / "lessons" / path.parent / midi).is_file():
            raise HTTPException(422, "Backing MIDI must already exist beside the lesson.")
        try:
            entry = catalog_entry(lesson, path)
            store(connection, lesson, entry, replace=lesson_id is not None)
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Lesson ID or active group position already exists.") from None


def lesson_routes(database: Path, runtime: Path) -> APIRouter:
    """Serve active lessons to signed-in players and keep archived JSON for the owner."""
    router = APIRouter(prefix="/v1/lessons", dependencies=[Depends(require_user)])
    owner = [Depends(require_owner)]
    aliases = runtime / "config/dynamics-v2-lesson-revisions.json"
    migration = json.loads(aliases.read_text()) if aliases.exists() else {}

    @router.get("")
    def catalog() -> list[dict]:
        entries = []
        with connect(database) as connection:
            rows = connection.execute(
                "SELECT id, folder, position, path, revision, content_hash, "
                "json_extract(payload_json, '$.title') AS title, "
                "coalesce(json_extract(payload_json, '$.practice.targetBpm'), "
                "json_extract(payload_json, '$.targetBpm')) AS target "
                "FROM lessons WHERE archived=0 ORDER BY folder, position"
            )
            for row in rows:
                entry = dict(
                    id=row["id"],
                    group=row["folder"],
                    order=row["position"],
                    path=row["path"],
                    title=row["title"],
                    lessonRevision=row["revision"],
                    contentHash=row["content_hash"],
                )
                if row["target"] is not None:
                    entry["targetBpm"] = row["target"]
                alias = migration.get(row["id"])
                if alias and alias["to"] == row["revision"]:
                    entry["previousDynamicsRevision"] = alias["from"]
                entries.append(entry)
        return entries

    @router.get("/export/all", dependencies=owner)
    def export() -> list[dict]:
        with connect(database) as connection:
            return [
                {"archived": bool(row["archived"]), "lesson": json.loads(row["payload_json"])}
                for row in connection.execute(
                    "SELECT archived, payload_json FROM lessons ORDER BY folder, position, id"
                )
            ]

    @router.get("/{lesson_id}")
    def read(lesson_id: str, digest: str | None = None) -> Response:
        with connect(database) as connection:
            row = connection.execute(
                "SELECT payload_json, content_hash FROM lessons WHERE id=? AND archived=0",
                (lesson_id,),
            ).fetchone()
        if row is None:
            raise HTTPException(404, "Unknown or archived lesson.")
        if digest is not None and digest != row["content_hash"]:
            raise HTTPException(409, "Lesson changed. Reload the catalog.")
        return Response(row["payload_json"], media_type="application/json")

    @router.post("", dependencies=owner, status_code=201)
    async def create(request: Request) -> dict:
        lesson = await read_object(request)
        await run_in_threadpool(write_lesson, database, runtime, lesson, None)
        return lesson

    @router.put("/{lesson_id}", dependencies=owner)
    async def replace(lesson_id: str, request: Request) -> dict:
        lesson = await read_object(request)
        await run_in_threadpool(write_lesson, database, runtime, lesson, lesson_id)
        return lesson

    @router.patch("/{lesson_id}", dependencies=owner, status_code=204)
    async def archive(lesson_id: str, request: Request) -> None:
        change = await read_object(request)
        if set(change) != {"archived"} or type(change["archived"]) is not bool:
            raise HTTPException(422, "Expected an archived boolean.")
        await run_in_threadpool(set_archived, database, lesson_id, change["archived"])

    return router


def set_archived(database: Path, lesson_id: str, archived: bool) -> None:
    with connect(database) as connection:
        connection.execute("BEGIN IMMEDIATE")
        try:
            result = connection.execute(
                "UPDATE lessons SET archived=? WHERE id=?", (archived, lesson_id)
            )
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Active group position already exists.") from None
        if not result.rowcount:
            raise HTTPException(404, "Unknown lesson.")
        if not connection.execute("SELECT 1 FROM lessons WHERE archived=0 LIMIT 1").fetchone():
            raise HTTPException(409, "Keep at least one active lesson.")
