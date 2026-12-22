# Backend migration and rollout

[PR #38](https://github.com/Gaeevy/rhythm-trainer/pull/38) merged into `main`
on 2026-12-22. This record combines the implementation results and the remaining
cutover checklist. After cutover, record verification in the PR,
update the runbooks and remove this plan and its index link. Apply the
[history criteria](../history/README.md#what-to-keep) to any migration evidence.

## Decisions and completed stages

| Stage | Result |
| --- | --- |
| 0–1.1 · Foundation | Introduced FastAPI, pinned toolchain and reproducible static builds. Pages artifacts remained byte-for-byte identical. |
| 2 · Authentication | Added user-scoped SQLite, transactional migrations, Argon2id and opaque cookie sessions. Tested restart, auth expiry, revocation and isolation. |
| 3 · History | Added immutable JSON storage and idempotent imports. A shared fixture covered scoring versions 1–3, midnight splits, zero logged time, revision aliases and prior mastery. A 5,000-record synthetic import round-tripped and reimported with zero inserts. |
| 4 · Browser synchronization | Added IndexedDB queue/cache and localStorage journal. Tested connection loss, tab close, reload, conflicts, auth expiry and concurrent tabs. |
| 5 · Packaging | Built the Linux arm64/amd64 image, checked excluded secrets/database paths and frontend byte parity. Rehearsed restart and snapshot recovery on a second local volume, including session revocation and full parity. |
| 6A · Railway rehearsal | Deployed one EU West service with `/data`, HTTPS and `/healthz`. Verified real-kit practice, redeploy persistence and recovery from a snapshot downloaded to the Mac. Removed synthetic data and cleared Railway browser site data. |
| 6B · Owner migration | Created the owner account, imported full Pages history, confirmed zero inserts on reimport and exact payload/progression parity. Stored verified production SQLite snapshot and both JSON exports in Documents. |

For implementation details, use [Backend](../development/backend.md), [History API](../development/history-api.md)
and [History format](../development/history-format.md). The earlier roadmap and stage-by-stage
verification remain in the merged PR and Git history.

Stage 5 checks on 2026-12-17 passed 248 Node and 58 Python tests. The local Docker
rehearsal verified 249 matching frontend files and a four-session recovery fixture
with zero unreconciled records. Restore and verification took 1.2 seconds on arm64
and 2.0 seconds on amd64 for the small local fixture. Railway recovery time and
standalone deployed cookie, origin and rate-limit checks were not measured.
The local automated suite covers the authentication behaviors.

## Stage 6C — Cutover

- [x] Add backend CI on pushes to `main` and verify the PR checks.
- [x] Merge PR #38.
- [x] Verify Pages and backend workflows on merge commit `e0a755f`.
- [x] Switch the existing Railway service to `main`; enable autodeploy and
  **Wait for CI**. The first `main` deployment succeeded. Railway API confirms
  the trigger tracks `main` with `checkSuites: true`, and `/healthz` is OK.
- [ ] Verify deployed revision, HTTPS, `/healthz`, sign-in and history; compare
  a full export with the migration baseline, accounting for additional practice.
- [x] Retire GitHub Pages after exporting history and verifying Railway health.
- [ ] Check kit input and sound on Railway.
- [ ] Test autodeploy on the documentation and CI PR; record the result and
  rollback checkpoint. Declare Railway the daily practice origin.

Use the verified Stage 6B snapshot for this cutover as agreed. For subsequent
application updates, take a snapshot before merge. Weekly portable snapshots and
local retention are in the [backup runbook](../operations/backups.md). Off-device Documents
storage and automation remain future work.
