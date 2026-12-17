# Production image and database recovery

Stage 5 packed the FastAPI app and the existing content-hashed frontend in
one image. The build uses the pinned Python, Node.js and uv versions. Its
runtime contains the packaged app and locked production dependencies.
Database startup still requires a writable mounted volume.

The local rehearsal created a synthetic account, imported history twice,
restarted the container and restored a SQLite snapshot into a second volume.
It compared full session payloads and recomputed practice totals and Mastered
BPM. A verified snapshot and owner-held JSON exports support Railway volume
backups. The [Railway runbook](../railway.md) describes the setup and recovery
steps.

The [Stage 5 roadmap entry](../backend-migration.md#stage-5-implementation)
records local results and the remaining Railway checks.
