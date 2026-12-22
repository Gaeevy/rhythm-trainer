---
name: backup
description: Save and verify a Rhythm Trainer production SQLite snapshot from Railway to Documents on a Mac. Use for $backup or a direct request to back up Rhythm Trainer. Questions about backups, status checks and ordinary PRs do not request a snapshot.
---

# Rhythm Trainer backup

Run from the root of this checkout. See the [backup policy and manual procedure](../../../docs/operations/backups.md#back-up-the-volume-and-history).
Use the operator's existing Railway CLI login. Check `railway whoami` and
`railway status` for the expected account, rhythm-trainer project and service,
production environment and rhythm-trainer-volume at /data. Stop on mismatch.
Do not relink or expose credentials.

For an authorized backup, run once on the Mac:

```sh
mise exec -- uv run --locked python -m scripts.railway_backup
```

The script verifies the SQLite snapshot and SHA-256, saves a receipt, then
removes its own temporary server copy. On failure report the stage and
remaining paths. Inspect before retrying. Do not remove older copies,
restore, redeploy or modify the live database.

Report the local path, size, verification and remote cleanup status.
Only synced server data is covered. Browser queues and JSON exports are separate.
