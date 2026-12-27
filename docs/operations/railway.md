# Railway deployment

## Rehearse locally

Run from the repository root with Docker running and the [pinned development
tools](../development/setup.md#setup) on your path. The rehearsal mounts new temporary
directories and uses a synthetic account and history.

```sh
task test:container
```

The [container check](../../scripts/test-container.sh) checks the build
context with dummy secret, database and WAL paths. It builds the image and
compares its frontend with the normal backend-mode build. Update
`.dockerignore` when adding runtime assets so both builds serve the same
files. The rehearsal verifies health and static routes, lesson creation, import and repeat
import, persistence across restart, and recovery to a second volume. It checks
the complete export, practice totals and Mastered BPM against the synthetic
fixture and confirms that a restored session cookie has been revoked.

## Configure the service

1. Get approval for the target Railway workspace, environment, source
   tracking and public HTTPS domain. Rehearse with synthetic data before
   importing owner history. Check
   `railway whoami` and `railway status` before operating on a linked service.
2. Connect the approved revision of **Rhythm Trainer** at the repository root.
   Clear any Start Command override and confirm the build log detects
   the root Dockerfile. The image listens on Railway's injected `PORT` with
   one Uvicorn worker. Select **EU West Metal** and one replica.
   [Dockerfiles](https://docs.railway.com/builds/dockerfiles) ·
   [Regions](https://docs.railway.com/deployments/regions)
3. Mount a persistent volume at `/data`. Railway sets
   `RAILWAY_VOLUME_MOUNT_PATH`. The app needs write access to that mount and
   creates `rhythm-trainer.sqlite3` there. Set `RHYTHM_TRAINER_ORIGIN` to the
   canonical public HTTPS origin with no trailing slash. Configure the domain
   target port to match the injected `PORT` (8080 in the initial deployment). Set the healthcheck
   path to `/healthz`. Allow a short outage during redeploy with a mounted
   volume. [Volumes](https://docs.railway.com/volumes/reference) ·
   [Public networking](https://docs.railway.com/networking/public-networking) ·
   [Healthchecks](https://docs.railway.com/deployments/healthchecks)
4. In the approved environment, open `railway ssh` and create the account
   once from `/app` with `.venv/bin/python -m backend.accounts create-user owner`.
   Use synthetic credentials in rehearsal. Enter the owner's password in
   the interactive prompt and keep it in the owner's password manager.
   [Railway SSH](https://docs.railway.com/cli/ssh) ·
   [Account commands](../development/setup.md#account-commands)
5. A new volume starts without lessons. For recovery, [restore the SQLite backup](backups.md#roll-back-or-restore).
   For a new installation, use the [owner CLI](../authoring/catalog.md) to add lessons.
6. Confirm Railway marks the deployment ready. From the public origin,
   verify `/healthz` returns `{"status":"ok"}`, the entry page loads and its
   hashed assets load. Under the synthetic account, verify sign-in,
   HTTPS cookie flags, origin checks, import and export, and that the history
   survives a redeploy. Uvicorn ignores forwarding headers so they cannot
   change the peer used by the sign-in limiter. Check the limiter from
   one test client with varied `X-Forwarded-For` values during the rehearsal.

## Release from GitHub

Railway serves daily practice from `main` with GitHub autodeploy and **Wait for CI** enabled.
The [CI workflow](../../.github/workflows/ci.yml) runs on pushes to `main`. Review PR checks before merge and verify the
resulting Railway deployment revision, `/healthz`, sign-in and practice
history. Wait for CI checks workflow conclusions and can ignore a cancelled
workflow when another workflow succeeded. Avoid cancelling required CI
checks. A single volume-backed replica has brief deployment downtime.
[Railway autodeploys](https://docs.railway.com/deployments/github-autodeploys)

See [Backups and recovery](backups.md) for SQLite snapshots and restoration.
