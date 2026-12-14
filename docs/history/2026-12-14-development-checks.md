# Development checks

The Practice Progress and Live Mastery Meter changes both needed repeated
focused browser checks while the full suite was running. Browser runs now build
in separate temporary directories by default. CI passes its existing Pages
artifact to the runner so the browser checks cover the files it will publish.

ESLint and Ruff joined the fast Node checks in CI and in pre-push. Pre-commit
checks the staged version of each file, and pre-push checks the commit behind
each outgoing branch. Those checks use separate inputs because both Git
operations can run while the working tree has uncommitted changes.

See [Checks](../development.md#checks) and [Git hooks](../development.md#git-hooks).
