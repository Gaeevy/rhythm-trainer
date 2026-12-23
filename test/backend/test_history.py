"""Exercise the API against a temporary SQLite database and browser history fixtures."""

import asyncio
import json
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Any

import pytest
from httpx import ASGITransport, AsyncClient

from backend import history
from backend.accounts import PASSWORD_HASHER, create_user
from backend.app import create_app
from backend.config import Settings
from backend.db import connect, schema_version
from backend.history_contract import decode_json

pytestmark = pytest.mark.anyio
SESSIONS = "/api/v1/practice-sessions"
IMPORT = "/api/v1/practice-history/import"
EXPORT = "/api/v1/practice-history/export"
LOGIN = "/api/v1/auth/login"
FIXTURE_PATH = Path(__file__).parent.parent / "fixtures" / "practice-history-v1.json"


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
def records() -> list[dict[str, Any]]:
    return json.loads(FIXTURE_PATH.read_text())["sessions"]


@pytest.fixture
async def service(tmp_path: Path) -> AsyncIterator[tuple[AsyncClient, AsyncClient, Settings]]:
    site = tmp_path / "site"
    site.mkdir()
    (site / "index.html").write_text("<html></html>")
    settings = Settings.development(database_dir=tmp_path)
    app = create_app(site, settings=settings)
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(
            transport=transport, base_url=settings.origin, headers={"Origin": settings.origin}
        ) as owner,
        AsyncClient(
            transport=transport, base_url=settings.origin, headers={"Origin": settings.origin}
        ) as second,
    ):
        password = "synthetic history password"
        password_hash = PASSWORD_HASHER.hash(password)
        with connect(settings.database) as connection:
            create_user(connection, "owner", password_hash)
            connection.execute(
                "INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, 0)",
                ("second", password_hash),
            )
        assert (
            await owner.post(LOGIN, json={"username": "owner", "password": password})
        ).status_code == 200
        yield owner, second, settings


def envelope(*records: Any) -> dict[str, Any]:
    return {"version": 1, "sessions": list(records)}


async def test_free_play_round_trip(service) -> None:
    owner, _, _ = service
    session = {
        "id": "timer",
        "lessonId": "free-play",
        "lessonTitle": "Free play",
        "lessonRevision": "free-play-v1",
        "startedAt": 1000,
        "endedAt": 2500,
        "bpm": 80,
        "terminationReason": "manual-stop",
        "practiceDate": "1970-01-01",
        "activeDurationMs": 1500,
        "loggedDurationMs": 1500,
        "assessedDurationMs": 0,
        "durationByDate": {"1970-01-01": 1500},
    }
    assert (await owner.post(SESSIONS, json=session)).status_code == 201
    assert (await owner.get(EXPORT)).json() == envelope(session)
    assert (await owner.post(IMPORT, json=envelope(session))).json()["identical"] == 1
    for changes in ({"endedAt": 2000}, {"mastery": {}}, {"lessonId": "ordinary"}):
        assert (await owner.post(SESSIONS, json=session | changes)).status_code == 422


async def test_import_daily_exports_and_retry(service, records) -> None:
    owner, _, _ = service
    for day, inserted in (("2026-12-31", 3), ("2027-01-01", 0)):
        daily = [record for record in records if day in record["durationByDate"]]
        response = await owner.post(IMPORT, json=envelope(*daily))
        assert response.status_code == 200
        assert response.json() == {"inserted": inserted, "identical": 3 - inserted}
    full = await owner.post(IMPORT, json=envelope(*records))
    assert full.json() == {"inserted": 1, "identical": 3}
    export = await owner.get(EXPORT)
    assert export.status_code == 200
    assert export.headers["content-disposition"] == 'attachment; filename="practice-history.json"'
    assert export.headers["cache-control"] == "no-store"
    assert decode_json(export.text) == decode_json(FIXTURE_PATH.read_text())
    retry = await owner.post(
        IMPORT, content=export.content, headers={"Content-Type": "application/json"}
    )
    assert retry.json() == {"inserted": 0, "identical": 4}


async def test_single_write_normalizes_only_for_comparison(service, records) -> None:
    owner, _, _ = service
    legacy = records[0]
    created = await owner.post(SESSIONS, json=legacy)
    assert (created.status_code, created.json()) == (201, {"inserted": 1, "identical": 0})
    equivalent = dict(reversed(list(legacy.items())))
    for key in ("liveScores", "sessionScores"):
        equivalent[key] = {**legacy[key], "stability": None}
    equivalent["instruments"] = {"snare": {**legacy["instruments"]["snare"], "stability": None}}
    repeated = await owner.post(SESSIONS, json=equivalent)
    assert (repeated.status_code, repeated.json()) == (200, {"inserted": 0, "identical": 1})
    response = await owner.post(SESSIONS, json={**legacy, "bpm": 121})
    assert response.status_code == 409
    assert response.json() == {"detail": {"conflicts": [{"record": 1, "id": legacy["id"]}]}}
    assert (await owner.get(EXPORT)).json() == envelope(legacy)


async def test_unfamiliar_versions_preserve_all_fields_and_exact_numbers(service, records) -> None:
    owner, _, settings = service
    future = {
        **records[2],
        "scoringVersion": 72,
        "dynamics": {"algorithmVersion": 89, "newMetric": {"shape": [1, False, None]}},
        "stability": {"algorithmVersion": 38, "rawEvaluations": ["raw"]},
        "mastery": {"policyVersion": 91, "steps": ["unknown"]},
        "precision": "__decimal__",
    }
    body = json.dumps(future).replace('"__decimal__"', "0.123456789012345678901234567891")
    assert (
        await owner.post(SESSIONS, content=body, headers={"Content-Type": "application/json"})
    ).status_code == 201
    assert decode_json((await owner.get(EXPORT)).text) == {
        "version": 1,
        "sessions": [decode_json(body)],
    }
    assert decode_json((await owner.get(SESSIONS)).text)["sessions"] == [decode_json(body)]
    for conflicting in (
        body.replace("567891", "567892"),
        body.replace("[1, false, null]", "[true, false, null]"),
        body.replace("[1, false, null]", "[null, false, 1]"),
    ):
        response = await owner.post(
            SESSIONS, content=conflicting, headers={"Content-Type": "application/json"}
        )
        assert response.status_code == 409
    with connect(settings.database) as connection:
        assert schema_version(connection) == 1


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("id", "   "),
        ("startedAt", True),
        ("endedAt", 1),
        ("bpm", "120"),
        ("loggedDurationMs", 123000),
        ("durationByDate", {"2027-02-29": 122000}),
        ("durationByDate", {"2027-01-01": 122000}),
        ("completedBars", 1),
        ("enabledInstruments", ["snare", "snare"]),
        ("instruments", {}),
        ("counts", {"matched": 1}),
        ("liveScores", {"overall": 101}),
        ("assessment", {"toleranceMs": -1}),
        ("mastery", {"policyVersion": 0}),
    ],
)
async def test_malformed_record_reports_row_and_preserves_history(
    service, records, field, value
) -> None:
    owner, _, _ = service
    assert (await owner.post(SESSIONS, json=records[2])).status_code == 201
    response = await owner.post(IMPORT, json=envelope(records[1], {**records[0], field: value}))
    assert response.status_code == 422
    expected_field = "completedLoops" if field == "completedBars" else field
    assert response.json() == {"detail": {"invalid": [{"record": 2, "field": expected_field}]}}
    assert (await owner.get(EXPORT)).json() == envelope(records[2])


async def test_import_duplicate_and_conflict_rollback(service, records) -> None:
    owner, _, _ = service
    first, second, third, _ = records
    assert (await owner.post(IMPORT, json=envelope(first, first))).json() == {
        "inserted": 1,
        "identical": 1,
    }
    response = await owner.post(
        IMPORT,
        json=envelope(second, {**first, "bpm": 121}, third, {**third, "extraDetails": [False]}),
    )
    assert response.status_code == 409
    assert response.json() == {
        "detail": {
            "conflicts": [{"record": 2, "id": first["id"]}, {"record": 4, "id": third["id"]}]
        }
    }
    assert (await owner.get(EXPORT)).json() == envelope(first)
    assert (await owner.post(IMPORT, json=envelope(second, third))).json() == {
        "inserted": 2,
        "identical": 0,
    }


async def test_sqlite_failure_rolls_back_before_acknowledgment(service, records) -> None:
    owner, _, settings = service
    with connect(settings.database) as connection:
        connection.execute(
            "CREATE TRIGGER stop_import BEFORE INSERT ON practice_sessions "
            "WHEN NEW.session_id = 'previous-export-id' BEGIN SELECT RAISE(FAIL, 'test'); END"
        )
    assert (await owner.post(IMPORT, json=envelope(*records))).status_code == 503
    assert (await owner.get(EXPORT)).json() == envelope()
    with connect(settings.database) as connection:
        connection.execute("DROP TRIGGER stop_import")
    assert (await owner.post(IMPORT, json=envelope(*records))).json() == {
        "inserted": 4,
        "identical": 0,
    }


async def test_concurrent_single_writes_and_imports(service, records) -> None:
    owner, _, _ = service
    first, second, *_ = records
    results = await asyncio.gather(
        owner.post(SESSIONS, json=first),
        owner.post(SESSIONS, json=first),
        owner.post(IMPORT, json=envelope(first, second)),
    )
    assert all(result.status_code in {200, 201} for result in results)
    assert sum(result.json()["inserted"] for result in results) == 2
    assert sum(result.json()["identical"] for result in results) == 2

    conflicting = [{**second, "id": "concurrent", "bpm": bpm} for bpm in (70, 71)]
    responses = await asyncio.gather(*(owner.post(SESSIONS, json=record) for record in conflicting))
    assert sorted(result.status_code for result in responses) == [201, 409]
    winner = responses[0].status_code != 201
    assert (await owner.get(EXPORT)).json() == envelope(first, second, conflicting[winner])


async def test_paged_pull_and_account_isolation(service, records) -> None:
    owner, second, _ = service
    for path in (SESSIONS, EXPORT):
        assert (await second.get(path)).status_code == 401
    for path in (SESSIONS, IMPORT):
        assert (await second.post(path, json=records[0])).status_code == 401
    assert (
        await second.post(
            LOGIN, json={"username": "second", "password": "synthetic history password"}
        )
    ).status_code == 200
    assert (await owner.post(SESSIONS, json=records[0])).status_code == 201
    second_record = {**records[0], "bpm": 150, "user_id": 1}
    assert (await second.post(SESSIONS, json=second_record)).status_code == 201
    # A tab with an old account selection cannot write using the new shared cookie.
    wrong_account = {"X-Rhythm-Trainer-User": "1"}
    assert (await second.post(SESSIONS, json=records[1], headers=wrong_account)).status_code == 401
    assert (
        await second.post(IMPORT, json=envelope(records[1]), headers=wrong_account)
    ).status_code == 401
    assert (await second.get(SESSIONS, headers=wrong_account)).status_code == 401
    assert (await second.get(EXPORT)).json() == envelope(second_record)
    assert (await second.get(SESSIONS)).json()["sessions"] == [second_record]
    for record in records[1:3]:
        assert (await owner.post(SESSIONS, json=record)).status_code == 201
    assert (
        await owner.post(SESSIONS, json=records[3], headers={"Origin": "https://other.example"})
    ).status_code == 403
    response = await owner.get(SESSIONS, params={"limit": 1})
    assert response.headers["cache-control"] == "no-store"
    first_page = response.json()
    assert first_page["hasMore"] is True
    assert first_page["sessions"] == records[:1]
    assert (await owner.post(SESSIONS, json=records[3])).status_code == 201
    last_page = (await owner.get(SESSIONS, params={"cursor": first_page["cursor"]})).json()
    assert last_page["sessions"] == records[1:3]
    assert last_page["hasMore"] is False
    new_page = (await owner.get(SESSIONS, params={"cursor": last_page["cursor"]})).json()
    assert new_page["sessions"] == records[3:]
    assert new_page["hasMore"] is False
    empty = (await owner.get(SESSIONS, params={"cursor": new_page["cursor"]})).json()
    assert empty == {"sessions": [], "cursor": new_page["cursor"], "hasMore": False}
    assert (await owner.get(EXPORT)).json() == envelope(*records)
    for cursor in ("nope", "2:1", "9223372036854775808", "0:9223372036854775808"):
        assert (await owner.get(SESSIONS, params={"cursor": cursor})).status_code == 422
    assert (await owner.get(SESSIONS, params={"limit": 101})).status_code == 422


async def test_limits_and_invalid_json(service, records, monkeypatch) -> None:
    owner, _, _ = service
    json_headers = {"Content-Type": "application/json"}
    assert (await owner.post(IMPORT, content="{}")).status_code == 415
    for invalid in (
        b'{"version":NaN}',
        b"\xff",
        b'{"a":1,"a":2}',
        b'{"version":true,"sessions":[]}',
    ):
        assert (await owner.post(IMPORT, content=invalid, headers=json_headers)).status_code == 422
    assert (await owner.post(IMPORT, json={"version": 2, "sessions": []})).status_code == 422
    nested = 70 * "[" + "null" + 70 * "]"
    body = json.dumps({**records[0], "extra": "nested"}).replace('"nested"', nested)
    assert (await owner.post(SESSIONS, content=body, headers=json_headers)).status_code == 422
    assert (
        await owner.post(SESSIONS, content=b" " * (history.RECORD_LIMIT + 1), headers=json_headers)
    ).status_code == 413
    assert (
        await owner.post(IMPORT, json=envelope({**records[0], "large": "x" * history.RECORD_LIMIT}))
    ).status_code == 413
    assert (
        await owner.post(IMPORT, json=envelope(*([None] * (history.IMPORT_RECORDS + 1))))
    ).status_code == 413
    # Deliver the request in chunks without Content-Length.
    monkeypatch.setattr(history, "IMPORT_LIMIT", 24)

    async def too_large() -> AsyncIterator[bytes]:
        yield b" " * 20
        yield b" " * 10

    assert (await owner.post(IMPORT, content=too_large(), headers=json_headers)).status_code == 413
    assert (await owner.get(EXPORT)).json() == envelope()


async def test_large_synthetic_export_round_trip(service, records) -> None:
    owner, _, _ = service
    many = [
        {**records[index % len(records)], "id": f"synthetic-{index}"}
        for index in range(history.IMPORT_RECORDS)
    ]
    body = json.dumps(envelope(*many), separators=(",", ":"), ensure_ascii=True)
    assert 8 * 1024**2 < len(body) <= history.IMPORT_LIMIT
    response = await owner.post(IMPORT, content=body, headers={"Content-Type": "application/json"})
    assert response.json() == {"inserted": len(many), "identical": 0}
    assert (await owner.get(EXPORT)).json() == envelope(*many)
    reimport = await owner.post(IMPORT, content=body, headers={"Content-Type": "application/json"})
    assert reimport.json() == {"inserted": 0, "identical": len(many)}


async def test_export_excludes_appends_after_snapshot(service, records, monkeypatch) -> None:
    owner, _, settings = service
    assert (await owner.post(IMPORT, json=envelope(*records[:2]))).status_code == 200
    original = history.export_chunks

    def append_during_export(database: Path, user_id: int, through: int) -> Iterator[str]:
        chunks = original(database, user_id, through)
        yield next(chunks)
        yield next(chunks)
        more = history.prepare_records(bytearray(json.dumps(records[2]).encode()), importing=False)
        history.append_records(settings.database, user_id, more)
        yield from chunks

    monkeypatch.setattr(history, "PAGE_SIZE", 1)
    monkeypatch.setattr(history, "export_chunks", append_during_export)
    assert (await owner.get(EXPORT)).json() == envelope(*records[:2])
    assert (await owner.get(SESSIONS)).json()["sessions"] == records[:3]
