# Rhythm Trainer backend migration

**Status** · Roadmap approved with the scope below. Complete each stage in order. Railway provisioning requires separate approval.

**Baseline** · Rhythm Trainer `main` at `7f46398`, verified against GitHub on
2026-12-16. Work on `feat/add-backend`. The stage table is the progress log.
Start at the first incomplete stage after approval.

## Current architecture

The app is static HTML, CSS and JavaScript ES modules. It uses bundled VexFlow,
JSON lessons, a generated catalog and local audio assets. MIDI, Web Audio,
notation, assessment, Score and the Mastery Meter run in the browser.
[Development](development.md#code-map) maps the modules.
[`scripts/site.py`](../scripts/site.py) builds `_site` with a relative
`runtime/<content-hash>/` base. Existing checks use Node 24, ESLint, Ruff, Python
unittest and Playwright Chrome at both the root and Pages mount. GitHub reports
a built Pages site using Actions from `main`. The
[Pages workflow](../.github/workflows/pages.yml) also runs checks on PRs and
gates artifact upload and deployment on `main`.

| Browser key | Data and migration |
| --- | --- |
| `rhythm-trainer.history.v1` | Detailed history in `{ "version": 1, "sessions": [...] }`. Migrate this data through the existing JSON export. |
| `rhythm-trainer.practice.v1` | Browser and kit preferences. Keep local. Re-enter or copy explicitly at cutover if needed. |
| `rhythm-trainer.session.v1.<lessonId>` | Last Score card values per lesson. Keep local and preserve the existing read/write path. These values lack the data needed to construct a detailed session. |

[`app.js`](../src/app.js) assigns the ID at Start and saves the completed
summary once through [`SessionHistory`](../src/session-history.js) on Stop or
other termination paths, including tab hide and page exit. No raw MIDI events
or individual hits are in the history format. A complete record means the
entire [session summary](../src/session-summary.js), including original lesson
ID, title and revision, timestamps, local practice date and `durationByDate`,
active, assessed and logged durations, bars and loops, BPM, enabled
instruments, input and termination details, assessment settings, live and
whole-session scores, counts, per-instrument statistics, and any `mastery`,
`dynamics` and `stability` data. A record can contribute zero logged time.

The JSON envelope is version **1**. Scoring versions **1–3** coexist in it.
Version 1 can omit Stability, version 2 retains pair-based Stability, and
version 3 records rolling Stability and Dynamics algorithm version 2. Current
import validates the complete file, fills legacy missing Stability score
fields with `null`, deduplicates by ID and rejects differing payloads for the
same ID. Full export and daily export use the same format. A daily export
includes the full record for each session with time on that day, even across
midnight. A failed localStorage save leaves the summary in memory and
exportable. Concurrent tabs can race during localStorage read/merge/write.

[`practice-progress.js`](../src/practice-progress.js) derives totals and
Mastered BPM from history. For records with `mastery`, it uses the stored
policy version and achievement. The current policy is version 2. For older
records without that field, it uses overall whole-session Score ≥85, at
least 120 assessed seconds, full lesson configuration and a matched note.
The catalog can recognize an earlier lesson revision through the reviewed
Dynamics revision mapping. Preserve original date splits, lesson revisions,
scores and policy data and keep the existing calculation. See
[Practice history](development.md#practice-history) and
[Practice Progress](practice.md#practice-progress).

## LangTut reference and verified environment

The neighboring checkout is `../langtut` at `77987b9` on
`codex/github-actions-ci`. Its local CI changes and deployed service were
inspected separately. LangTut uses Python 3.13, Flask, vanilla JavaScript,
an app factory, feature routes, service modules and Pydantic models. SQLite
owns application data through SQLAlchemy, with a `users` table, foreign keys
and user-scoped uniqueness. Existing schema migrations use an explicit script
and a backup and restore runbook. Local configuration uses Dynaconf and
environment overrides. Dependencies use `pyproject.toml` and `uv.lock`. Tests use
pytest fixtures and mock external calls. Its multi-stage Dockerfile installs
locked production dependencies and starts a Uvicorn process. The inspected CI
branch checks Ruff, pytest, container health, and exclusion of dummy secrets
and database files from the build. [LangTut repository](https://github.com/Gaeevy/langtut)

Railway CLI authentication succeeded. Read-only status showed one online
LangTut production service in EU West with a persistent volume. Deployment
metadata confirmed a successful deploy from `master`, Dockerfile builder, one
replica and a root healthcheck. Backup schedule and restore history for LangTut
are unverified. Transfer the locked dependency workflow, route/data separation,
user ownership, image checks and backup discipline. For Rhythm Trainer use
direct environment settings and a dedicated health endpoint. LangTut's Flask
templates, OAuth and Sheets integration solve different requirements. Railway
documents that new services cannot opt into the legacy `railway.toml` format.
Confirm supported setup options at provisioning. A root Dockerfile and
documented service settings are sufficient for this proposal.
[Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles) ·
[Railway configuration](https://docs.railway.com/config-as-code)

Local discovery found authenticated Git and gh access, Railway CLI 5.71.0,
Node 24.22.1, npm 11.19.1, uv 0.9.9, Ruff 0.17.7 and the SQLite CLI.
The original tooling used Python 3.9.6 and Stage 1 initially used a separate
Python 3.12 environment. Stage 1.1 moved both modes to standard CPython 3.14.
The Docker client was installed and its daemon was unreachable during
discovery. Use the CI image test or start a local daemon when image work begins.

## Target architecture and repository

Serve the existing frontend and a versioned REST API from **one FastAPI
service** on Railway over HTTPS. Use the Python version pinned in
[.python-version](../.python-version), uv and a lockfile, Uvicorn with one worker,
Pydantic for the HTTP contract, stdlib `sqlite3` for transactions, and Ruff and pytest with
HTTPX for backend checks. FastAPI fits the JSON-first interface and provides
schema validation and in-process HTTP testing. The existing browser code
requires no Flask or template integration. The small number of tables and
queries fit explicit SQL and numbered migrations.
[FastAPI static files](https://fastapi.tiangolo.com/tutorial/static-files/)

Use one multi-stage Docker image built from this repository for one Railway
service. Build the content-hashed frontend with the existing Pages packaging
pipeline and package it with FastAPI. Take Node.js and uv versions from
`.tool-versions`, and Python from `.python-version`, in the image build and
check them in CI when the Dockerfile is added. Install Python production dependencies from `uv.lock`
with `uv sync --locked --no-dev`. Copy the packaged frontend, backend and
production dependencies into the runtime image with the matching Python
interpreter at the path expected by the virtual environment. Keep the build tools and
development dependencies in the build stages. Mount SQLite on the Railway
persistent volume. Add an explicit opt-in marker for API mode to the Railway
artifact. Register `/api/v1` and
`/healthz` before the root static mount. Test a JSON API 404, a real static
404 and correct root asset URLs. In API mode resolve the API from the origin,
independently of the HTML base URL. Serve HTML with revalidation, hashed
assets with long cache lifetimes and private API responses with
`Cache-Control: no-store`. Keep MIDI, audio, hit timestamps, ticks, notation
and live scoring on their current client paths. Authentication and network
requests run outside those paths. Keep Pages in its current local-only mode.

| Path | Role |
| --- | --- |
| `index.html`, `style.css`, `src/`, `lessons/`, `config/`, `assets/` | Existing frontend. Add a small browser history store and sync module beside `session-history.js`. |
| `backend/app.py`, `backend/config.py`, `backend/auth.py`, `backend/accounts.py` | App factory, settings, auth routes, authenticated-user dependency and operator account commands. |
| `backend/db.py`, `backend/migrations/` | SQLite connection setup and ordered SQL migrations. |
| `backend/history.py`, `backend/history_contract.py` | History routes/storage and record validation. |
| `test/backend/`, `test/fixtures/practice-history-v1.json` | Pytest API/SQLite tests and synthetic JSON fixtures shared with Node tests. |
| `pyproject.toml`, `uv.lock`, `Dockerfile`, `.dockerignore` | Locked Python tooling and reproducible image. Keep the existing Pages setup working during migration. |
| `.github/workflows/backend.yml` | Backend checks on feature pushes and PRs. Stage 5 adds container checks. Deployment requires separate approval. |

Use an explicit static path and a SQLite path on the attached volume in
production. Validate the mount and writability and fail startup on an invalid
path. Run migrations after the volume mounts, before readiness, in a
transaction where supported. Use an explicit schema version, foreign keys on
each connection, a bounded busy timeout and short transactions. Test
concurrent inserts and backups. Plan for brief deploy downtime on one
volume-backed replica. Keep DB files, WAL sidecars, backups and local secrets
out of Git, the static artifact and the image.
[Railway volumes](https://docs.railway.com/volumes/reference) ·
[Railway healthchecks](https://docs.railway.com/deployments/healthchecks)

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
split invariants, and fields shared across scoring versions. Preserve
complete original payloads, including absent fields, unknown fields and
records for lessons missing from the catalog. Treat scoring, dynamics,
stability and mastery versions as data. A new scoring algorithm that keeps
the record contract requires no backend release. The browser continues to
interpret its supported versions. Preserve unfamiliar versions in the
local store and JSON exports even if the current UI cannot display their
scores.

Compare parsed JSON for idempotency, ignoring object key order and
preserving array order and numeric values. Treat legacy missing Stability
score fields and explicit `null` as equivalent for comparison, as the v1
browser import does. Apply that comparison without changing the saved
payload. Keep the first accepted payload for each ID. Reject a genuinely
different payload and report the conflicting ID.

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
next pull. Stage 4 must persist a returned cursor only after its complete
page is durable locally. Exports stream complete records up to the
high-water mark captured when the request starts.

Write requests accept UTF-8 `application/json`. Invalid records return
`422` with `detail.invalid` entries of `{record, field}`. Conflicts return
`409` with `detail.conflicts` entries of `{record, id}`. Record numbers start
at 1. Both failures leave prior history intact. The server acknowledges
writes after commit. Authentication supplies `user_id` for all history
operations. Use the operator recovery procedure below for data repair.

A single write has a 128 KiB body limit. Imports allow 16 MiB per body and
5,000 records. Each record must fit in 128 KiB when encoded as compact JSON
with non-ASCII characters escaped. Record values allow up to 64 levels of
nesting. Exceeding a size or count limit returns `413`. For an export above
the import limit, retain the original file and divide its sessions into
separate v1 envelopes. Each envelope commits independently. Compare the
combined result with the original after importing all batches.

## Authentication and synchronization

Provision and recover the owner account with the
[operator commands](development.md#account-commands). Hash passwords with
Argon2id through `argon2-cffi`. Use randomly generated tokens with only their
hashes stored in SQLite. Set a host-only `HttpOnly`, `Secure`,
`SameSite=Lax` cookie with a 30-day server and cookie lifetime in production.
Require the configured same-origin `Origin` on unsafe browser requests,
validate the host, rate-limit login and use generic auth errors. Revoke
sessions on logout, password rotation and database restore. Keep secrets
and session payloads out of logs. Allow non-Secure cookies only in explicit
local development.

Require sign-in on first use of the backend application. An already-loaded
app can keep a signed-in user practicing during a connection loss with a
loaded lesson and its audio. IndexedDB stores pending and acknowledged
sessions by origin and user. Pending records survive a browser restart and
sync after the browser loads the app again and reconnects. Reauthenticate
when the server session has expired. On logout hide account history and
retain that account's pending sessions for its next sign-in. Browser
preferences and last Score card values stay origin-local.

Cold startup without a network connection, Service Workers, offline asset
caching and PWA functionality are outside the Stage 4 scope.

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

## Migration, backup and rollback

1. While Pages is live, export full v1 JSON on each browser or profile with
   history. Keep original files privately. Run the existing parser and a
   parity report that compares distinct IDs, counts by scoring version,
   total and per-day logged milliseconds, per-lesson totals and Mastered
   BPM by lesson revision. Verify overlapping daily exports, sessions
   across midnight, zero-time records, old mastery fallback and reviewed
   revision mappings with synthetic fixtures. A conflicting ID requires
   comparing the original records before proceeding.
2. Import through the new origin after sign-in. Browser storage is
   origin-scoped, so use the existing file picker to move the data. Import
   again to verify zero inserts and export a fresh server copy. Compare
   normalized full payloads and recompute the parity report with the current
   frontend functions. Use one practice origin after declaring cutover, or
   reconcile both exports before switching back. Keep the Pages URL as a
   fallback. Confirm controls, MIDI permission and sound on the Railway
   origin with the MPS-850.
3. Keep off-volume SQLite snapshots and separate owner-held JSON exports.
   Use managed Railway backups if the plan supports them. Verify recovery
   with synthetic data before relying on the backup procedure.
   [Backup procedure](railway.md#back-up-the-volume-and-history)
4. Choose rollback or restore based on SQLite schema compatibility and data
   integrity. Reconcile browser queues and server exports before resuming
   sync. Record backup age, restoration time and unreconciled sessions.
   [Recovery procedure](railway.md#roll-back-or-restore)

## Implementation stages

Each stage updates this roadmap with the result, tests and remaining
decisions in the same commit, then pushes to `feat/add-backend`. Run existing
fast checks before pushing, keep the Pages deploy guard, and keep stages
independently reviewable. Follow [project instructions](../AGENTS.md).
On completion, update current guides and record the decisions in
[history](history/README.md).

| Stage and status | Acceptance and required tests | Suggested commit |
| --- | --- | --- |
| **0 · Discovery complete** | Compare repos and verify GitHub and Railway read access. Review local links and confirm the diff contains planning documentation only. | `docs: plan the backend migration` |
| **1 · Local service and tooling complete** | Locked Python environment starts FastAPI and serves the existing artifact in opt-in mode. Run Ruff, pytest route/health/cache/MIME checks and Playwright against the API mount. Build the unchanged Pages artifact and check both static mounts. | `build: serve the packaged frontend with FastAPI` |
| **1.1 · Developer tooling and reproducibility complete** | Verify pinned standard CPython 3.14, locked installs, Task commands, hook checks, both static mounts and FastAPI through CI. Preserve Pages deploy guards and defer the production Docker image to Stage 5. | `build: standardize toolchain and development workflows` |
| **2 · SQLite and authentication complete** | One operator-created account can sign in and out. Fresh DB and repeated startup work, invalid mounts or migrations fail readiness, and DB state survives restart. Test migration failure, constraints, expiry/revocation, origin checks, bad credentials, rate limiting, cookie flags and isolation with two test users. | `feat: add SQLite storage and sign-in` |
| **3 · History contract and API complete** | API round-trips complete version 1–3 scoring records in the v1 envelope. Shared Node/pytest fixtures cover missing or null Stability, date splits, revision aliases, zero-time records, malformed fields, duplicate and conflicting IDs, concurrent writes, rollback, import retry and paged reads. Compare normalized payloads and progression before and after import. Test acceptance and full round-trip of unfamiliar scoring and mastery versions without schema changes. | `feat: persist and import practice history` |
| **4 · Browser queue and history UI complete** | An already-loaded app keeps practicing during a connection loss. Playwright covers offline Stop, tab hide and close, recovery of persisted queues when the app loads again, two tabs, timeouts after commit, auth expiry, quota/write failure, cache refresh, and full and daily exports with pending records. Test first-use sign-in and event-triggered pulls. Run the existing Progress, transport, analytics and MIDI scenarios in both modes. | `feat: synchronize practice history from the browser` |
| **5 · Image and local recovery rehearsed** | Build with locked dependencies and a dummy secret/DB exclusion check. Run container health and static tests with a mounted temp directory, restart, snapshot and restore, and compare fixture history and parity reports. Add the Railway setup and rollback runbook. Provision and rehearse on Railway only after explicit approval. | `build: package and verify the Railway deployment` |
| **6 · Approved rollout** | Verify deployment, portable backups, restore rehearsal, reimport parity on the owner's export and real-kit Chrome checks. Verify Pages still serves normally. Record deployment and rollback checkpoints in the roadmap using non-private references. | `docs: record migration and cutover checks` |

### Stage 1 implementation

Stage 1 introduced the [local FastAPI service](development.md#local-fastapi-service).
It serves the opt-in artifact, exposes `/healthz` and reserves `/api/v1`. The backend
workflow runs lint, HTTP tests and the Chrome scenarios against Uvicorn.
On 2026-12-16, Ruff, 5 backend pytest tests, 9 Python tooling tests and
244 Node tests passed. Chrome passed 4 scenarios through Uvicorn and 27
scenarios on each of the two static mounts. All 245 files in the Pages
artifact matched the prior builder byte for byte.
The browser test command generates the source catalog before loading its
test modules, so it also runs from a clean checkout.

### Stage 1.1 implementation

At Stage 1.1, the toolchain pins specified standard CPython 3.14.11, Node.js
24.22.1, uv 0.13.16 and Go Task
3.55.0. The Taskfile, Git hooks and both CI workflows use the locked Python
and Node dependencies. Ruff and pytest configuration live in `pyproject.toml`.
A clean runtime-only install excluded development dependencies. The Pages
artifact matched all 245 files from the Python 3.12 build byte for byte.
On 2026-12-16, all seven Task commands were exercised. Lint and format
checks passed, along with 244 Node tests, 14 Python tests, 54 Chrome
scenarios across both Pages mounts, and 4 through FastAPI. The toolchain
check rejected a mismatched Python pin.
See [development setup](development.md#setup) for command usage.

### Stage 2 implementation

The initial SQLite migration creates `users`, `auth_sessions` and
`practice_sessions`. SQLite `user_version` tracks storage migrations.
Startup applies pending migrations in one transaction. Each connection
enables foreign keys and has a five-second busy timeout. Readiness checks
the database and schema. In production, the Railway healthcheck host is
allowed only for `GET /healthz`. [Railway healthcheck host](https://docs.railway.com/deployments/healthchecks#healthcheck-hostname)

Sign-in issues an opaque 30-day cookie and saves only its token hash.
The single-process login limiter allows five attempts per peer and twenty
total per 60-second window, with at most two concurrent password checks.
Stage 5 must verify the Railway healthcheck and trusted proxy behavior with
the deployed app.

On 2026-12-16, `task check` passed lint and format checks, 244 Node tests and
32 Python tests. The backend tests covered transaction rollback, startup
and restart, database constraints, authentication and two-user isolation.
A loopback HTTP smoke test verified sign-in, session lookup and logout.
Chrome passed four FastAPI scenarios. All 245 files in the static Pages
artifact matched Stage 1.1 byte for byte.

### Stage 3 implementation

The [history routes](../backend/history.py) use the Stage 2 schema and
`require_user`. Single writes and imports share validation and equality
rules. The write transaction serializes concurrent writers and keeps the
first accepted payload. The [storage contract](../backend/history_contract.py)
checks common fields and leaves version-specific algorithm data intact.
Object key order and legacy missing Stability scores affect comparison
only. Storage schema and browser scoring versions remain independent.

The [shared synthetic export](../test/fixtures/practice-history-v1.json)
covers scoring versions 1–3, midnight splits, zero logged time, a removed
lesson, legacy mastery and a prior lesson revision. Pytest compares the
complete API export with the fixture. The Node tests verify matching
sessions, per-day and per-lesson totals and Mastered BPM after overlapping
daily imports. A separate 5,000-record, 10.30 MiB synthetic import
round-tripped and reimported with zero inserts.

On 2026-12-16, `task check` passed lint and format checks, 246 Node tests
and 56 Python tests, including 24 history API tests. A loopback HTTP
round-trip preserved normalized payloads and browser progression. Chrome
passed four scenarios through FastAPI. All 245 static Pages artifact files
matched Stage 2 byte for byte.

### Stage 4 implementation

Backend mode uses the [account panel](../src/history-account-view.js) and
[history sync](../src/synced-history.js). Static Pages continues to use its
localStorage history. The queue, acknowledged sessions and pull cursor use
[IndexedDB](../src/history-database.js). The synchronous journal holds one
entry per finalized session until its IndexedDB write commits. Cache updates
and cursor advancement share a transaction. The API checks the browser's
expected account against its session cookie before accepting history
requests, including when another tab switches accounts.

Sync starts on app load, session completion, reconnect and reauthentication.
Transient failures retry with backoff and honor `Retry-After`. The app
keeps rejected sessions for export and shows the saved server copy on an ID
conflict. A cache rebuild keeps pending records and their recorded conflicts.
Full and daily browser exports include distinct pending sessions. Imported
records and unfamiliar scoring and mastery data retain their payloads. The
existing Progress calculations still use recorded practice time.

See [Practice History](practice.md#practice-progress) for offline limits,
exports and account behavior. The [local test setup](development.md#local-fastapi-service)
uses synthetic accounts in a fresh database.

On 2026-12-17, `task check` passed lint and format checks, 248 Node tests and
56 Python tests. Chrome passed 54 scenarios across both Pages mounts and
15 through FastAPI. The focused sync rerun also verified that the UI reports
an active initial pull until the server response arrives. Real-kit timing
and audible sound quality remain part of the rollout checks.

A repeat run found that sampling the native output clock twice could change
the rounded score in the saved Score card test. That test now uses one clock
sample for each simulated hit and verifies the exact saved score.
Both backend CI runs and the full Pages CI suite passed on that revision.

### Stage 5 implementation

The [Dockerfile](../Dockerfile) builds the backend-mode site with the pinned
Node.js, Python and uv tools. The runtime keeps the packaged site, standard
CPython and locked production dependencies. It runs one Uvicorn worker on
the injected port and uses the mounted SQLite volume. The runtime ignores
forwarding headers for client identity. The
[Railway runbook](railway.md) owns the setup, backup and recovery procedures.

On 2026-12-17, `task check` passed 248 Node tests and 58 Python tests. The
image built for Linux arm64 and amd64. The Docker context excluded dummy
secrets, SQLite and WAL files. The 249 frontend files in the arm64 image
matched the ordinary backend-mode build byte for byte.

The [local Docker rehearsal](railway.md#rehearse-locally) verified health,
static assets, persistence after restart, snapshot integrity, session
revocation and exact payloads after restore. The fixture retained 4 distinct
IDs, 365,619 ms of logged practice and 126 Mastered BPM for its current
lesson revision. Restore and verification took 1.2 seconds on arm64 and
2.0 seconds on amd64, using snapshots 0.3 and 0.5 seconds old respectively.
Both left zero unreconciled records. These measurements cover the small
synthetic fixture and a local volume.

### Stage 6 rollout

[Stage 6A](plans/stage-6a.md) deployed the backend branch to Railway and
verified practice, redeploy persistence and recovery from a portable snapshot.
[Stage 6B](plans/stage-6b.md) migrated owner history with full export parity
and a verified production snapshot. Follow the [Stage 6C plan](plans/stage-6c.md)
to merge, verify the `main` checks and switch Railway deployment tracking.

## Remaining rollout decisions and risks

- Use one EU West replica and portable backups on Hobby. Brief deployment
  downtime is acceptable. The first verified production snapshot is retained
  on the owner's Mac. Off-device backup of Documents and backup automation
  remain future work.
- Reconcile any practice added on Pages since the migration before declaring
  cutover. Preferences and last Score card values remain local.
- Access is limited to the operator-created account. The implementation uses
  SQLite and built-in authentication with a 30-day session. Public
  registration, external auth providers and PostgreSQL are out of scope.
