# Railway deployment and owner history migration

Stages 6A and 6B deployed the backend branch to a single Railway production
environment with a persistent SQLite volume and manual deployment. The
owner verified real practice, persistence after redeploy and recovery from
a portable snapshot downloaded to the Mac. The synthetic database was
removed and the browser site data was cleared before creating the owner
account.

The complete Pages history was imported. Reimport added zero sessions, and
the fresh Railway export passed full record and progression parity. A
production SQLite snapshot passed local verification and checksum comparison.
Hobby does not permit creation of managed volume backups in the dashboard,
so the agreed procedure uses weekly portable snapshots and backups before
updates. The [runbook](../railway.md) describes the storage location and
recovery procedure. Automated backups and off-device Documents backups
remain future work.

Stage 6C still needs backend CI on `main`, merge and deployment source
cutover. The [Stage 6A plan](../plans/stage-6a.md) records rehearsal results
and outstanding checks, and the [Stage 6B plan](../plans/stage-6b.md) records
migration verification.
