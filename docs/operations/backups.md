# Backups and recovery

## Back up the volume and history

The Railway dashboard on 2026-12-19 required Pro to create volume backups
or enable schedules. On Hobby, use portable SQLite snapshots retained
off-volume and keep the owner's JSON exports separately. Take a portable
snapshot weekly and before a database migration or recovery. Routine frontend
changes do not require a separate snapshot.
Store timestamped snapshots under `~/Documents/Backups/Rhythm Trainer/SQLite`
and JSON exports under
the sibling `JSON` directory. Keep eight weekly copies. This is local
storage until a separate Documents backup arrangement is configured.
If managed backups become available, enable daily,
weekly and monthly schedules and verify the first completed backup.
[Railway backups](https://docs.railway.com/volumes/backups)

On the Mac, use [`$backup`](../../.agents/skills/backup/SKILL.md) or run
`mise exec -- uv run --locked python -m scripts.railway_backup` from the repository root.
The [script](../../scripts/railway_backup.py) saves a private receipt beside the
snapshot with the deployment, revision when available, UTC time and SHA-256.
If a step fails, inspect the printed paths before retrying. No automatic
pruning or scheduling is configured.

### Manual snapshot

Create a portable SQLite snapshot inside the running service. The backup command uses SQLite's backup API and
publishes a private file only after schema, integrity and foreign-key checks.
The destination must be a new path.

In `railway ssh`, confirm the service and run:

```sh
cd /app
snapshot_name="rhythm-trainer-backup-$(date -u +%Y-%m-%d_%H%M%S).sqlite3"
/app/.venv/bin/python -m backend.backup snapshot \
  "$RAILWAY_VOLUME_MOUNT_PATH/rhythm-trainer.sqlite3" "$RAILWAY_VOLUME_MOUNT_PATH/$snapshot_name"
sha256sum "$RAILWAY_VOLUME_MOUNT_PATH/$snapshot_name"
echo "$snapshot_name"
```

Exit SSH. From the Mac, substitute the printed filename for `SNAPSHOT_NAME`:

```sh
umask 077
backup_dir="$HOME/Documents/Backups/Rhythm Trainer/SQLite"
mkdir -p "$backup_dir"
railway volume files --volume rhythm-trainer-volume download \
  /SNAPSHOT_NAME "$backup_dir/SNAPSHOT_NAME"
chmod 600 "$backup_dir/SNAPSHOT_NAME"
mise exec -- uv run --locked python -m backend.backup verify "$backup_dir/SNAPSHOT_NAME"
shasum -a 256 "$backup_dir/SNAPSHOT_NAME"
```

Compare checksums, record the compatible application revision, then remove
only the temporary server snapshot over SSH. Keep the live database intact.
[SQLite backup API](https://docs.python.org/3/library/sqlite3.html#sqlite3.Connection.backup) ·
[Railway file transfer](https://docs.railway.com/cli/ssh)

## Roll back or restore

For an application fault with a compatible SQLite schema, choose the
known-good deployment under **Deployments → Rollback** and retain the current
volume. Review the saved domain and environment settings because Railway
also restores the previous variables. Check health and compare the history
export after rollback. [Railway rollback](https://docs.railway.com/deployments/deployment-actions#rollback)

For data damage or an incompatible schema, rehearse this sequence with
synthetic history before using it on owner data.

1. Agree on a write pause and disable autodeploy during recovery. Export the [lesson catalog](../authoring/catalog.md), the latest readable server history and all
   browser queues. Close practice tabs and take a protected snapshot if
   possible. Preserve the current volume for recovery.
2. Put the service into maintenance with a temporary Start Command of
   `sleep infinity` and clear the healthcheck path for that deployment.
   Verify the public app is unavailable before touching the database.
3. For a Railway backup, choose **Restore** in Backups. Review the staged
   volume swap and deploy the maintenance revision. Railway retains the
   previous volume unmounted. For a portable snapshot, preserve the current
   database and its WAL, SHM and journal files in a separate directory on the
   stopped volume, or attach a new volume if the original is damaged. Upload
   the verified local file as `/rhythm-trainer.sqlite3` using
   `railway volume files --volume rhythm-trainer-volume upload LOCAL_PATH /rhythm-trainer.sqlite3`.
   Set file mode `0600` in the container.
   [Railway backup restoration](https://docs.railway.com/volumes/backups#how-to-restore-a-backup)
4. While the app is still stopped, SSH into the maintenance deployment
   and run the checks below with a compatible revision. Confirm the
   expected mount before running the account command.

   ```sh
   cd /app
   /app/.venv/bin/python -m backend.backup verify \
     "$RAILWAY_VOLUME_MOUNT_PATH/rhythm-trainer.sqlite3"
   /app/.venv/bin/python -m backend.accounts revoke-sessions
   ```

5. Restore the image Start Command and the `/healthz` check. Confirm the
   restored database is ready and requires a fresh sign-in. Reimport
   reviewed post-backup records by ID. With the owner, export the browser
   cache and pending queue, then use **Rebuild history cache** with other
   tabs closed. Compare the export before resuming practice.
6. Record backup age, recovery time and unreconciled records. Re-enable
   autodeploy after verification.

## Check export parity

Use the [Practice History](../practice/progress.md#import-export-and-sync) exports. Compare
the recovered export with one or more original exports. The report lists
distinct IDs, scoring-version counts, logged milliseconds by date and lesson,
and Mastered BPM by lesson revision. The comparison uses the browser's
session parser and progression functions. Keep the input files and report
private.

```sh
node scripts/history-parity.mjs --compare recovered.json original.json
```

To include `currentMasteredBpm`, save the [active lesson list](../authoring/catalog.md)
with `task lessons -- --origin https://your-host --user owner list > active.json`.
Add `--catalog active.json` to the comparison. Without it, current mastery is
`null` and the report still checks each recorded revision.

For an origin move, repeat the import and confirm it adds zero sessions.
Before switching to a new origin, check the MPS-850 and audible sound in Chrome there.
