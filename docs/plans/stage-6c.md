# Stage 6C — Merge and production cutover

1. Run backend checks on PRs and pushes to `main`. Review the documentation
   updates and wait for the refreshed PR checks to pass.
2. With merge approval, merge PR #38. Wait for both the Pages and backend
   workflows on the resulting `main` commit to succeed.
3. Switch the existing Railway service to `main`, verify its source and
   configuration, and enable GitHub autodeploy with Wait for CI. Deploy the
   verified `main` commit if the branch switch does not deploy it.
4. Verify the deployed commit, HTTPS, `/healthz`, sign-in and history.
   Compare the full history export with the migration baseline and reconcile
   any additional practice since migration. Check MIDI and sound on the kit.
5. Confirm Pages remains available as a fallback and declare Railway the
   practice origin. Record the deployment revision and rollback checkpoint.

Reuse the verified Stage 6B snapshot for this cutover as agreed with the owner.
For subsequent application updates, take a portable snapshot before merging
the change to `main`. Follow the [release and recovery runbook](../railway.md).
