# Backend architecture

One FastAPI service on Railway serves the packaged frontend and the versioned
REST API over HTTPS. MIDI, audio, notation and scoring run in the browser.
Local development runs the same service with a separate SQLite database.

## Service and storage

- [App factory](../../backend/app.py) registers `/healthz` and `/api/v1` before the
  root static mount. HTML revalidates, content-hashed assets cache for one year,
  and API responses use `Cache-Control: no-store`.
- [Dockerfile](../../Dockerfile) builds the frontend using the repository
  pins, then copies the site, interpreter and locked production dependencies into
  the runtime stage. Uvicorn runs one worker with the injected `PORT`.
- [Database](../../backend/db.py) uses standard `sqlite3` and numbered migrations.
  Startup validates the mounted volume and applies migrations in a transaction
  before readiness. Each connection enables foreign keys and a five-second busy
  timeout. `/healthz` checks schema availability. Keep database and secret files
  out of Git, build contexts and static artifacts.
- [Lesson routes](../../backend/lessons.py) serve the [catalog API](../authoring/catalog.md#api).
  SQLite schema 2 stores lesson JSON, position, asset path, archive state,
  [assessment revision](history-format.md#lesson-revisions) and a content hash.
  The hash guards against mixing a stale menu entry with updated JSON.
  Owner writes use the packaged [browser validator](../../src/lesson.js) via
  the pinned Node executable. An empty catalog still offers Swing Generator.
  Returning players with a cached account can also use the generator if the
  catalog API is unavailable at startup. Reload to reconnect the catalog.
- [History routes](../../backend/history.py) and [validation](../../backend/history_contract.py)
  enforce the [history API contract](history-api.md). The browser history format
  and scoring versions evolve independently of SQLite schema migrations.
- See [Railway](../operations/railway.md) for deployment, [Backups](../operations/backups.md) for recovery,
  and [Testing](testing.md) for checks and the frontend code map.

## Authentication

Provision and recover the owner account with the
[operator commands](setup.md#account-commands). Hash passwords with
Argon2id through `argon2-cffi`. Use randomly generated tokens with only their
hashes stored in SQLite. Set a host-only `HttpOnly`, `Secure`,
`SameSite=Lax` cookie with a 30-day server and cookie lifetime in production.
Require the configured same-origin `Origin` on unsafe browser requests,
validate the host, rate-limit login and use generic auth errors. Revoke
sessions on logout, password rotation and database restore. Keep secrets
and session payloads out of logs. Allow non-Secure cookies only in explicit
local development.

The single-process login limiter allows five attempts per peer and twenty total
per 60 seconds, and at most two concurrent password checks. Uvicorn ignores
forwarded headers for peer identity. The Railway healthcheck host is permitted
only for `GET /healthz`.

## Browser sync

Require sign-in on first use of the backend application. An already-loaded
app can keep a signed-in user practicing during a connection loss with a
loaded lesson and its audio. IndexedDB stores pending and acknowledged
sessions by origin and the account ID and username. Pending records survive a
browser restart and sync after the app loads and reconnects. Reauthenticate
when the server session has expired. On logout hide account history and
retain that account's pending sessions for its next sign-in. Browser
preferences and last Score card values stay origin-local.

Cold startup without a network connection, Service Workers, offline asset
caching and PWA functionality are outside the supported offline workflow.

1. Finalize the existing summary locally. Commit the queue entry before
   uploading. Use a per-ID synchronous localStorage journal for lifecycle
   stops where an IndexedDB transaction may be interrupted. Adopt journal
   entries on startup and delete them only after the IndexedDB commit.
   Report storage failures and offer export for volatile data. Verify tab
   hide and reload in Chrome. Abrupt termination before finalization or
   clearing browser storage can still lose unsynced work.
2. Flush on startup, session completion, reconnect and reauthentication.
   Back off transient failures and honor `Retry-After` when present. Pause
   delivery on `401`. Retain invalid or conflicting records for resolution
   and export. Move an acknowledged entry from pending to cache in one local
   transaction. Duplicate attempts across tabs are safe through server
   idempotency.
3. Pull new server rows on the same sync triggers. Persist the pull cursor
   after its page is merged into the acknowledged cache in one transaction.
   Append-only sync has one pull cursor per user and needs no periodic
   polling. Keep a single sync run active per tab and make commits safe
   across tabs. Merge the cache and pending records by ID for Progress and
   exports with stable ordering for ties. For a conflict, display the saved
   record and offer a separate download of the conflicting local record.
   After an operator restores history, explicitly rebuild the browser's
   acknowledged cache and pull cursor with **Rebuild history cache** after
   exporting its data and closing other app tabs. Preserve and reconcile
   the pending queue.
