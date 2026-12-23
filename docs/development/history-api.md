# Practice history API and SQLite schema

## Storage and API

| Table | Initial fields and constraints |
| --- | --- |
| `users` | `id` primary key, unique `username`, `password_hash`, `created_at`. |
| `auth_sessions` | Hash of random opaque token as primary key, `user_id` foreign key, `expires_at`. Index by user. |
| `practice_sessions` | Monotonic integer `row_id` for pagination, `user_id` foreign key, `session_id` text, `ended_at_ms`, `received_at`, full `payload_json`, unique `(user_id, session_id)` and index `(user_id, row_id)`. |

Store each session as immutable JSON with minimal columns for lookup and
paging. Accept current UUIDs, the historical 32-hex fallback and other
nonempty text IDs. IDs must be valid Unicode text without a NUL character.
Keep IDs in request bodies.
Validate the supported envelope, identity, timestamps, duration and date
split invariants, and fields shared across scoring versions. Validate
[Free play](history-format.md#free-play) separately for timer records. Preserve
complete original payloads, including absent fields, unknown fields and
records for lessons missing from the catalog. Treat scoring, dynamics,
stability and mastery versions as data. A new scoring algorithm that keeps
the record contract requires no backend contract change. The browser continues to
interpret its supported versions. Preserve unfamiliar versions in the
local store and JSON exports even if the current UI cannot display their
scores.

Compare parsed JSON for idempotency, ignoring object key order and
preserving array order and numeric values. Treat legacy missing Stability
score fields and explicit `null` as equivalent for comparison, as the v1
browser import does. Apply that comparison without changing the saved
payload. Keep the first accepted payload for each ID. Reject a genuinely
different payload and report the conflicting ID.

## Endpoints

| Endpoint | Contract |
| --- | --- |
| `GET /healthz` | Return `200` after startup with a readable database and expected schema. Return `503` if the database becomes unavailable. |
| `GET /api/v1/auth/session` | Return `{ "id": 1, "username": "owner" }` for a valid session or `401`. |
| `POST /api/v1/auth/login` | Accept JSON with `username` and `password`. Return the same user object and set the session cookie on `200`. Return `401` for invalid credentials or `429` with `Retry-After` when limited. |
| `POST /api/v1/auth/logout` | Revoke the session, expire the cookie and return `204`, including for repeated requests. |
| `GET /api/v1/practice-sessions` | Return `{sessions, cursor, hasMore}` by ascending `row_id`. The optional `cursor` query parameter continues after the last row. Default `limit` is 25, allowed range is 1–100. The first page captures a high-water mark so each pull finishes. |
| `POST /api/v1/practice-sessions` | Submit a complete record. Return `{inserted, identical}` with `201` for a new record or `200` for an identical retry. Return `409` for conflicting content. |
| `POST /api/v1/practice-history/import` | Accept the v1 envelope and return `{inserted, identical}` on `200`. Validate before writing and commit the file atomically. The counts include each input row, including identical repetitions in the same file. |
| `GET /api/v1/practice-history/export` | Download the v1 envelope from a consistent user-scoped snapshot. Browser exports also include local unsynced sessions. |

Treat the cursor as an opaque string. Start without a cursor and send the
returned cursor until `hasMore` is false. Use the final cursor to start the
next pull. The browser persists a returned cursor only after its complete
page is durable locally. Exports stream complete records up to the
high-water mark captured when the request starts.

Write requests accept UTF-8 `application/json`. Invalid records return
`422` with `detail.invalid` entries of `{record, field}`. Conflicts return
`409` with `detail.conflicts` entries of `{record, id}`. Record numbers start
at 1. Both failures leave prior history intact. The server acknowledges
writes after commit. Authentication supplies `user_id` for all history
operations. Use the [recovery procedure](../operations/backups.md#roll-back-or-restore) for data repair.

## Write limits

A single write has a 128 KiB body limit. Imports allow 16 MiB per body and
5,000 records. Each record must fit in 128 KiB when encoded as compact JSON
with non-ASCII characters escaped. Record values allow up to 64 levels of
nesting. Exceeding a size or count limit returns `413`. For an export above
the import limit, retain the original file and divide its sessions into
separate v1 envelopes. Each envelope commits independently. Compare the
combined result with the original after importing all batches.
