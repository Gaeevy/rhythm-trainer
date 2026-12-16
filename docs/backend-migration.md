# Rhythm Trainer backend migration

**Status** · Discovery complete. Implementation and provisioning await review.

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
Node 24.22.1 and npm 11.19.1 with project dependencies installed, uv 0.9.9,
Ruff 0.17.7 and the SQLite CLI. The current system and Rhythm Trainer virtual
environment use Python 3.9.6. Verify uv-managed Python 3.12 in Stage 1. The
Docker client is installed and its daemon was unreachable. Use the CI image
test or start a local daemon when image work begins.

## Target architecture and repository

Serve the existing frontend and a versioned REST API from **one FastAPI
service** on Railway over HTTPS. Use Python **3.12** to match current
Rhythm Trainer CI, uv and a lockfile, Uvicorn with one worker, Pydantic for the
HTTP contract, stdlib `sqlite3` for transactions, and Ruff and pytest with
HTTPX for backend checks. FastAPI fits the JSON-first interface and provides
schema validation and in-process HTTP testing. The existing browser code
requires no Flask or template integration. The small number of tables and
queries fit explicit SQL and numbered migrations.
[FastAPI static files](https://fastapi.tiangolo.com/tutorial/static-files/)

Build the same content-hashed static artifact for Docker. Add an explicit
opt-in marker for API mode to the Railway artifact. Register `/api/v1` and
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
| `backend/app.py`, `backend/config.py`, `backend/auth.py` | App factory, settings, auth routes and authenticated-user dependency. |
| `backend/history.py`, `backend/history_schema.py`, `backend/db.py`, `backend/migrations/` | History routes/storage, version-specific validation, connection setup and ordered SQL migrations. |
| `test/backend/`, `test/fixtures/history/` | Pytest API/SQLite tests and synthetic JSON fixtures shared with Node tests. |
| `pyproject.toml`, `uv.lock`, `Dockerfile`, `.dockerignore` | Locked Python tooling and reproducible image. Keep the existing Pages setup working during migration. |
| `.github/workflows/backend.yml` | Backend and container checks on feature pushes and PRs. Deployment is a separate approved operation. |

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
| `users` | `id` primary key, unique `username`, `password_hash`, `created_at`, opaque `history_generation` for clear and restore. |
| `auth_sessions` | Hash of random opaque token as primary key, `user_id` foreign key, `expires_at`; index by user. |
| `practice_sessions` | Monotonic integer `row_id` for pagination, `user_id` foreign key, `session_id` text, `ended_at_ms`, `received_at`, full `payload_json`, unique `(user_id, session_id)` and index `(user_id, row_id)`. |

Store each session as immutable validated JSON, with minimal columns for
lookup and paging. Accept current UUIDs and the historical 32-hex fallback.
The existing v1 parser accepts other nonempty IDs. Retain such IDs on import
without rewriting them and use a body field for lookup. Validate nested
stats, date split and count invariants against shared fixtures. Keep
unknown fields on supported records. Compare parsed JSON after the same
legacy Stability normalization as the browser. Ignore object key order,
preserve array order and avoid rounding. Reject unsupported scoring or
mastery versions with a visible error and preserve the source file for later
recovery. Retain records for lessons that are missing from the current catalog.

| Endpoint | Contract |
| --- | --- |
| `GET /healthz` | Deployment readiness after schema and database checks. Return minimal status without private details. |
| `GET /api/v1/auth/session` | Current user and history generation or `401`. |
| `POST /api/v1/auth/login`, `POST /api/v1/auth/logout` | Verify credentials and issue a cookie, or revoke its session and expire the cookie. |
| `GET /api/v1/practice-sessions` | User-scoped pages of complete sessions, in ascending `row_id` order, with a stable upper bound captured on the first page. Return generation and opaque next cursor. Expired generations require a fresh read. |
| `POST /api/v1/practice-sessions` | Submit one complete record with the expected history generation in a request header. Return `201` for new, `200` for an identical retry and `409` for differing content or a stale generation, with distinct error codes. |
| `POST /api/v1/practice-history/import` | Accept the v1 envelope with expected generation in a request header. Validate before writing and commit the file atomically. Return inserted and identical counts. On invalid records or conflicts, report affected rows and leave server history intact. |
| `GET /api/v1/practice-history/export` | Download the v1 envelope from a consistent user-scoped snapshot. Browser exports also include local unsynced sessions. |
| `DELETE /api/v1/practice-history` | Proposed for confirmed clear. Require the current generation, delete the user's detailed history and rotate generation in one transaction. |

Server identity supplies `user_id` for every query and write. Enforce
request and record limits, return actionable errors for invalid or oversized
files and make limits explicit before cutover. Use synthetic large exports to
choose initial limits. Validate generation in the write transaction, and
acknowledge only after commit. Use the same ID and equality rules for single
writes and imports.

## Authentication and synchronization

Provision one user through a documented operator command. Hash passwords
with Argon2id through a maintained library, and rotate credentials through
the same operator workflow. Use randomly generated tokens with only their
hashes stored in SQLite. Set an expiring host-only `HttpOnly`, `Secure`,
`SameSite=Lax` cookie in production. Require the configured same-origin
`Origin` on unsafe browser requests, validate the host, rate-limit login,
and use generic auth errors. Revoke sessions on logout, password rotation and
database restore. Keep secrets and session payloads out of logs. Cover
plaintext-cookie behavior only in explicit local development.

Use IndexedDB for complete session records pending delivery and a cache of
acknowledged history, scoped to the signed-in user and origin. Allow practice
when the API is offline. Resume queues for a previously authenticated user
after reauthentication. For a first visit with no known owner, keep new
records as local drafts and ask the user to attach them after sign-in.
Hide cached account history on explicit logout and keep its pending records
for that account. The shared-browser threat model is an open decision.

1. Finalize the existing summary locally. Commit the queue entry before
   uploading. Use a small per-ID synchronous localStorage journal for
   lifecycle stops where an IndexedDB transaction may be interrupted.
   Adopt journal entries on startup, deleting them only after the IndexedDB
   commit. Treat uncommitted data as volatile and report storage failures with
   an export action. Verify tab hide and reload in Chrome. Abrupt termination
   before session finalization or clearing browser storage can still lose
   unsynced work.
2. Flush on startup, sign-in, reacquired connectivity, focus and after local
   save. Back off transient failures, honoring `Retry-After` when present.
   Pause on `401` and retain invalid, conflicting or stale records for visible
   resolution and export. Move an acknowledged entry from pending to cache
   in one local transaction. Duplicate attempts from two tabs are safe
   through server idempotency.
3. Refresh the server snapshot after sign-in, on reconnect and periodically
   while the app is open. Replace the acknowledged cache only after a
   complete generation-consistent read. Sequence cache apply and local
   acknowledgments so an older snapshot cannot remove a newer local commit.
   Merge the acknowledged cache and local pending records by ID for the
   existing Progress UI and JSON exports. Use stable ordering for ties. If
   an ID conflicts, show the saved record and offer a separate download of
   the conflicting local record so neither copy is lost.
   Size-test full refresh before introducing incremental replication.
4. For clear, propose requiring an online connection and no pending writes on
   the initiating browser, plus an explicit confirmation. Rotation fences
   off automatic uploads from another browser's old queue and causes cache
   refresh. Old pending records remain exportable and require an explicit
   reimport. Keep settings and the last Score card values available.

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
3. Enable automated Railway volume backups. Proposed schedule is daily and
   weekly, with monthly retention subject to owner review. Rehearse a
   restore with synthetic data before relying on the schedule. For a
   portable pre-migration or pre-clear snapshot, create a SQLite-consistent
   copy with the SQLite backup API, run integrity and foreign-key checks and
   keep a protected off-volume copy. Maintain separate owner-held JSON
   exports for origin moves and recovery. Railway restores are limited to
   the same project and environment.
   [Railway volume backups](https://docs.railway.com/volumes/backups) ·
   [Python SQLite backup API](https://docs.python.org/3/library/sqlite3.html#sqlite3.Connection.backup)
4. Roll back application code to a known-good image while preserving the
   volume when the schema is compatible. For incompatible schema or data
   damage, pause writes and sync, export the latest readable server history
   and each outstanding queue, preserve the current volume, restore a
   verified backup, check it, then rotate history generation and revoke
   auth sessions before reopening. Reimport reviewed post-backup records by
   ID. To return to Pages, combine Railway and browser exports through the
   Pages importer and verify the parity report. Record backup age,
   restoration time and any unreconciled records during the rehearsal.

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
| **1 · Local service and tooling** | Locked Python environment starts FastAPI and serves the existing artifact in opt-in mode. Run Ruff, pytest route/health/cache/MIME checks and Playwright against the API mount. Build the unchanged Pages artifact and check both static mounts. | `build: serve the packaged frontend with FastAPI` |
| **2 · SQLite and authentication** | One operator-created account can sign in and out. Fresh DB and repeated startup work, invalid mounts or migrations fail readiness, and DB state survives restart. Test migration failure, constraints, expiry/revocation, origin checks, bad credentials, rate limiting, cookie flags and isolation with two test users. | `feat: add SQLite storage and sign-in` |
| **3 · History contract and API** | API round-trips complete version 1–3 scoring records in the v1 envelope. Shared Node/pytest fixtures cover missing or null Stability, date splits, revision aliases, zero-time records, malformed fields, duplicate and conflicting IDs, concurrent writes, rollback, import retry and paged reads. Compare normalized payloads and progression before and after import. Add and test the clear transaction if approved. | `feat: persist and import practice history` |
| **4 · Browser queue and history UI** | Practice and local history remain available during network failure. Playwright covers offline Stop, tab hide/close, reload, two tabs, timeouts after commit, auth expiry, quota/write failure, merge and cache refresh, and full/daily export with pending records. If clear is approved, test stale clients, pending entries and explicit reimport. Re-run the existing Progress, transport, analytics and MIDI scenarios in both modes. | `feat: synchronize practice history from the browser` |
| **5 · Image, backups and release rehearsal** | Build with locked dependencies and a dummy secret/DB exclusion check. Run container health and static tests with a mounted temp directory, restart, snapshot and restore, and compare fixture history and parity reports. Add the Railway setup and rollback runbook. Provision and rehearse on Railway only after explicit approval. | `build: package and verify the Railway deployment` |
| **6 · Approved rollout** | Verify deployment, scheduled backups, restore rehearsal, reimport parity on the owner's export and real-kit Chrome checks. Verify Pages still serves normally. Record deployment and rollback checkpoints in the roadmap using non-private references. | `docs: record migration and cutover checks` |

## Decisions for review and risks

- Confirm the proposed sign-in duration and owner password recovery process.
  Decide whether shared-device use requires additional browser-cache
  protection. Browser storage can be read by someone using the same profile.
- Confirm whether **Clear practice history** on Railway should delete server
  history across browsers as proposed. Review the required export and stale
  queue handling before implementing the destructive route.
- Choose the Railway workspace, region, HTTPS domain and deployment branch
  policy at provisioning. Confirm acceptable downtime, backup retention and
  off-volume storage location. Estimate capacity from a sanitized history
  size and set a recovery point and recovery time target.
- Confirm which Chrome profiles supply source exports and whether to carry
  over settings and last Score card values outside detailed history. Browser
  storage can be lost before sync if it is cleared or evicted. Report pending
  writes in the UI and rehearse failure and recovery before cutover.
