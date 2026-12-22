# Stage 6A — Railway deployment and rehearsal

Use one new Railway project, its production environment and one service.
Manually deploy `feat/add-backend` with autodeploy disabled and synthetic data.
Stage 6B prepares clean storage
and imports owner history. Stage 6C switches deployment tracking to `main`.
The owner performs the deployment with guidance.

| Step | Acceptance |
| --- | --- |
| 1. Confirm workspace and source | Verify `My Projects`, usage limits, repository, branch and passing CI. Disable GitHub autodeploy. |
| 2. Configure service | Root Dockerfile, EU West Metal, one replica, `/data` volume, public HTTPS domain, canonical `RHYTHM_TRAINER_ORIGIN`, and `/healthz`. |
| 3. Deploy | Build and deployment logs confirm the expected revision, injected port, successful startup and healthy database. Check the public entry page and assets. |
| 4. Verify account and practice | Create a synthetic account. Verify login, logout, HTTPS cookie flags, origin checks, login limiting, MPS-850 input, audible playback and session sync. Export the test history. |
| 5. Verify persistence | Redeploy, sign in from a fresh browser session, and compare the exported history with the baseline. |
| 6. Verify recovery | Hobby cannot create managed backups. Create and transfer a verified portable SQLite snapshot. Restore synthetic history, revoke restored sessions, rebuild the browser cache and compare exports. Record recovery time and backup age. Agree on a backup cadence. |
| 7. Review | Check usage and deployment revision, confirm Pages still serves, document results and agree on the clean storage and account setup for Stage 6B. |

Follow the [Railway runbook](../railway.md) for commands, recovery and export
parity. Keep test exports private. Preserve synthetic storage until rehearsal
verification is complete, then agree on cleanup before importing owner data.
Before Stage 6C, enable backend CI on pushes to `main` and verify the Railway
deployment branch and Wait for CI settings.

## Rehearsal results

- The service runs on Railway in EU West with a volume at `/data`. The
  public domain targets port 8080, matching the runtime `PORT`.
- The owner signed in, practiced on the kit and exported two test sessions.
  The export after redeploy was byte-for-byte identical to the original.
- A portable SQLite snapshot passed verification on the owner's Mac. With
  FastAPI stopped, the owner moved the original database aside, uploaded
  the local snapshot, verified it, revoked sessions and redeployed.
  The service returned to Online, `/healthz` returned OK, and the new
  history export was byte-for-byte identical to the original. The parity
  report confirmed two distinct sessions and 97,030 ms of logged practice.
- After the recovery rehearsal, the service was stopped and the synthetic
  database and its on-volume copies were removed. The verified release was
  deployed again. The new database passed verification and contains zero
  users, login sessions and practice sessions. The service is Online and
  `/healthz` returns OK.
- The owner cleared site data for the Railway origin and reloaded the page.
  The agreed backup cadence is weekly and before updates. Proceed to
  [Stage 6B](stage-6b.md). Recovery time and deployed cookie, origin and
  rate-limit checks were not measured separately; the local automated checks
  cover the latter behaviors.
