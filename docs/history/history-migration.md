# Why verify a migration outside the original browser?

**2026-12-22.** Moving from GitHub Pages to Railway changed the origin.
The old browser retained its own history. On Railway an export can include
unsynced sessions, so a successful reload alone cannot establish server parity.

We imported the original JSON twice to verify idempotency. After additional
MIDI practice and a [production deployment](https://github.com/Gaeevy/rhythm-trainer/actions/runs/51126399049),
a private window showed the history. The SQLite records matched the union
of the original export and the new daily export by ID and content. Practice
totals and mastery also agreed. This let us retire the migration plan.

For future moves, keep the full source export and account for intervening
practice in the [parity check](../operations/backups.md#check-export-parity).
