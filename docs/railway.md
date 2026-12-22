# Railway deployment and recovery

## Rehearse locally

Run from the repository root with Docker running and the [pinned development
tools](development.md#setup) on your path. The rehearsal mounts new temporary
directories and uses a synthetic account and history.

```sh
docker build --tag rhythm-trainer:rehearsal .
uv run --locked python scripts/site.py catalog
uv run --locked python -m scripts.container_smoke rhythm-trainer:rehearsal
```

The [backend workflow](../.github/workflows/backend.yml) checks the build
context with dummy secret, database and WAL paths. It builds the image and
compares its frontend with the normal backend-mode build. Update
`.dockerignore` when adding runtime assets so both builds serve the same
files. The rehearsal verifies health and static routes, import and repeat
import, persistence across restart, and recovery to a second volume. It checks
the complete export, practice totals and Mastered BPM against the synthetic
fixture and confirms that a restored session cookie has been revoked.

## Configure the service

1. Get approval for the target Railway workspace, environment, source
   tracking and public HTTPS domain. Follow the [Stage 6A plan](plans/stage-6a.md)
   to rehearse in the new production environment with synthetic data before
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
   canonical public HTTPS origin with no trailing slash. Set the healthcheck
   path to `/healthz`. Allow a short outage during redeploy with a mounted
   volume. [Volumes](https://docs.railway.com/volumes/reference) ·
   [Public networking](https://docs.railway.com/networking/public-networking) ·
   [Healthchecks](https://docs.railway.com/deployments/healthchecks)
4. In the approved environment, open `railway ssh` and create the account
   once with `/app/.venv/bin/python -m backend.accounts create-user owner`.
   Use synthetic credentials in rehearsal. Enter the owner's password in
   the interactive prompt and keep it in the owner's password manager.
   [Railway SSH](https://docs.railway.com/cli/ssh) ·
   [Account commands](development.md#account-commands)
5. Confirm Railway marks the deployment ready. From the public origin,
   verify `/healthz` returns `{"status":"ok"}`, the entry page loads and its
   hashed assets load. Under the synthetic account, verify sign-in,
   HTTPS cookie flags, origin checks, import and export, and that the history
   survives a redeploy. Uvicorn ignores forwarding headers so they cannot
   change the peer used by the sign-in limiter. Check the limiter from
   one test client with varied `X-Forwarded-For` values during the rehearsal.

## Back up the volume and history

The Railway dashboard on 2026-12-19 required Pro to create volume backups
or enable schedules. On Hobby, use portable SQLite snapshots retained
off-volume and keep the owner's JSON exports separately. Take a portable
snapshot weekly and before merging application updates that trigger autodeploy. Store timestamped snapshots
under `~/Documents/Backups/Rhythm Trainer/SQLite` and JSON exports under
the sibling `JSON` directory. Keep eight weekly copies. This is local
storage until a separate Documents backup arrangement is configured.
If managed backups become available, enable daily,
weekly and monthly schedules and verify the first completed backup.
[Railway backups](https://docs.railway.com/volumes/backups)

Before a migration or recovery, create a portable SQLite snapshot from
inside the running service. The backup command uses SQLite's backup API and
publishes a private file only after schema, integrity and foreign-key checks.
The destination must be a new path.

```sh
snapshot_dir=$(mktemp -d)
/app/.venv/bin/python -m backend.backup snapshot \
  "$RAILWAY_VOLUME_MOUNT_PATH/rhythm-trainer.sqlite3" "$snapshot_dir/history.sqlite3"
/app/.venv/bin/python -m backend.backup verify "$snapshot_dir/history.sqlite3"
```

Transfer the verified file through Railway SSH to protected off-volume
storage. Record its creation time, compatible application revision and
checksum. Verify the transferred copy and remove the temporary copy after
the retained copy is confirmed. Use `uv run --locked python -m backend.backup
verify PATH` on a local checkout of the compatible revision.
[SQLite backup API](https://docs.python.org/3/library/sqlite3.html#sqlite3.Connection.backup) ·
[Railway file transfer](https://docs.railway.com/cli/ssh)

## Release from GitHub

After the [Stage 6C cutover](plans/stage-6c.md), track `main` with GitHub
autodeploy and **Wait for CI** enabled. Both Pages and backend workflows
run on pushes to `main`. Review PR checks before merge and verify the
resulting Railway deployment revision, `/healthz`, sign-in and practice
history. Wait for CI checks workflow conclusions and can ignore a cancelled
workflow when another workflow succeeded. Avoid cancelling required backend
checks. A single volume-backed replica has brief deployment downtime.
[Railway autodeploys](https://docs.railway.com/deployments/github-autodeploys)

## Roll back or restore

For an application fault with a compatible SQLite schema, choose the
known-good deployment under **Deployments → Rollback** and retain the current
volume. Review the saved domain and environment settings because Railway
also restores the previous variables. Check health and compare the history
export after rollback. [Railway rollback](https://docs.railway.com/deployments/deployment-actions#rollback)

For data damage or an incompatible schema, rehearse this sequence with
synthetic history before using it on owner data.

1. Agree on a write pause. Export the latest readable server history and all
   browser queues. Close practice tabs and take a protected snapshot if
   possible. Preserve the current volume for recovery.
2. Put the service into maintenance with a temporary Start Command of
   `sleep infinity` and clear the healthcheck path for that deployment.
   Verify the public app is unavailable before touching the database.
3. For a Railway backup, choose **Restore** in Backups. Review the staged
   volume swap and deploy the maintenance revision. Railway retains the
   previous volume unmounted. For a portable snapshot, attach a new
   volume in the approved environment and place the verified file there as
   `rhythm-trainer.sqlite3` with file mode `0600`. Preserve the source
   database and any SQLite journal or WAL files on the original volume.
   [Railway backup restoration](https://docs.railway.com/volumes/backups#how-to-restore-a-backup)
4. While the app is still stopped, SSH into the maintenance deployment
   and run the checks below with a compatible revision. Confirm the
   expected mount before running the account command.

   ```sh
   /app/.venv/bin/python -m backend.backup verify \
     "$RAILWAY_VOLUME_MOUNT_PATH/rhythm-trainer.sqlite3"
   /app/.venv/bin/python -m backend.accounts revoke-sessions
   ```

5. Restore the image Start Command and the `/healthz` check. Confirm the
   restored database is ready and requires a fresh sign-in. Reimport
   reviewed post-backup records by ID. With the owner, export the browser
   cache and pending queue, then use **Rebuild history cache** with other
   tabs closed. Compare the export before resuming practice.
6. Record backup age, time from write pause to verified service, and
   unreconciled records. Use that result to choose recovery targets before
   cutover. If returning to Pages, combine the latest server and browser
   exports with the Pages importer, then verify the combined history.

## Check export parity

Use the [Practice History](practice.md#practice-progress) exports. Compare
the recovered export with one or more original exports. The report lists
distinct IDs, scoring-version counts, logged milliseconds by date and lesson,
and Mastered BPM by lesson revision. The comparison uses the browser's
session parser and progression functions. Keep the input files and report
private.

```sh
uv run --locked python scripts/site.py catalog
node scripts/history-parity.mjs --compare recovered.json original.json
```

For an origin move, repeat the import and confirm it adds zero sessions.
Before cutover, check the MPS-850 and audible sound in Chrome on the
Railway origin. Keep the Pages URL available for rollback.
