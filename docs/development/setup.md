# Local development and accounts

## Setup

The repository pins Node.js, uv and Go Task in
[`.tool-versions`](../../.tool-versions). On macOS, install mise with
`brew install mise`, then run `mise install` from the repository root. mise
reads this existing file and keeps each pinned tool in its own install
directory. Use `mise exec -- <command>` to run a command with these versions,
without changing your global PATH. asdf also reads `.tool-versions`.

uv installs the Python version in
[`.python-version`](../../.python-version) into its managed runtimes. This file
accepts a major.minor or major.minor.patch pin.
[Node.js releases](https://nodejs.org/en/download) ·
[uv installation](https://docs.astral.sh/uv/getting-started/installation/) ·
[Go Task releases](https://github.com/go-task/task/releases)

If `uv sync` reports that no managed Python interpreter is available, install
the pinned version with `mise exec -- uv python install "$(cat .python-version)"`.

If you use fnm, read the Node.js version from the shared pin.

```sh
node_version=$(awk '$1 == "nodejs" {print $2}' .tool-versions)
fnm install "$node_version"
fnm use "$node_version"
```

```sh
mise exec -- task setup
mise exec -- task dev
```

To run `task` directly in zsh, add this line to `~/.zshrc`, open a new
terminal, then run `mise install` in the repository:

```sh
eval "$(mise activate zsh)"
```

With mise or asdf active, `task setup` and `task dev` use the repository pins.

Open [localhost:8000](http://localhost:8000) in Chrome. `task setup` installs
dependencies from `uv.lock` and `package-lock.json` and installs the Git
hooks. `task dev` builds an isolated artifact in a temporary directory,
serves it through FastAPI and responds at `/healthz`. Restart after frontend
edits to rebuild. Create the local account
once before signing in. Use `task dev -- --port 8001` to choose another
port. [Account commands](#account-commands)

### Toolchain updates

A second Python pin used to reject valid runtimes for minor-only pins.
Keep the Python version in one file.

Edit [`.python-version`](../../.python-version) to change Python. Keep its major
and minor version aligned with `requires-python` in `pyproject.toml`, then
refresh `uv.lock` with `uv lock` when dependencies or the Python constraint
change. `task toolchain` checks the Python constraint and actual runtime
version and build. Edit [`.tool-versions`](../../.tool-versions) for Node.js, uv
and Go Task. CI uses the
same [setup action](../../.github/actions/setup-toolchain/action.yml) to read
the Node.js, uv and Go Task pins. The checks job verifies the toolchain. The image build
uses the Python pin from `.python-version` and the other pins from
`.tool-versions`. See
[backend architecture](backend.md#service-and-storage).

### Local FastAPI service

Run `task test:browser:backend` for a disposable database, isolated build
and local FastAPI server. Use `TEST_PORT=8766 task test:browser:backend`
if port 8765 is busy. See [browser suites](testing.md#checks).

FastAPI keeps local SQLite data in `.rhythm-trainer/rhythm-trainer.sqlite3`
across restarts. To isolate a test or a second local instance, create a
private directory outside the site artifact and pass `--db-dir DIR` to
`task dev --`. Tests and CI use temporary databases. FastAPI applies SQLite
migrations before serving requests. `/healthz` checks that the database and
expected schema are readable.

### Local lessons

`task dev` loads [five examples](testing.md#lesson-fixtures) only when
the local lesson table is empty. An existing catalog survives restarts.
Local practice works without Railway.

| Command | Local result |
| --- | --- |
| `task dev:reset` | Replace lessons with the examples. |
| `task dev:pull-lessons` | Replace lessons with the Railway catalog, including archived lessons. |

Run these commands from the repository root. Pull prompts for the production
owner username and password. To specify the username, use
`task dev:pull-lessons -- --user NAME`. To test against another service, add
`--origin http://localhost:8001` after `--`. Both commands also accept the
same `--db-dir DIR` as `task dev`.

The commands change only local lessons. They keep accounts, history and
browser settings. Before replacing a nonempty catalog, the command saves a
verified `before-catalog-*.sqlite3` snapshot beside the local database.
A failed download, invalid lesson, missing MIDI file or duplicate active
position leaves the previous catalog intact. Reload the page after success.
MIDI clips come from the checkout. See [asset locations](../authoring/catalog.md#backing-assets).

### Account commands

Run these commands from an interactive terminal. Use `create-user` once for
the owner. Use `reset-password` to recover access and revoke that account's
sessions. Use `revoke-sessions` after restoring a database and before reopening
the service. The password commands prompt twice without showing the password.

```sh
mise exec -- uv run --locked python -m backend.accounts --local create-user owner
mise exec -- uv run --locked python -m backend.accounts --local reset-password owner
mise exec -- uv run --locked python -m backend.accounts --local revoke-sessions
```

For a custom local directory, place `--db-dir DIR` before the command name.
On the production service, omit `--local` and use the service environment
with the mounted volume. `RHYTHM_TRAINER_ORIGIN` specifies the public HTTPS
origin without a trailing slash. `RAILWAY_VOLUME_MOUNT_PATH` is set by
Railway. The backend checks that this directory is mounted and writable.
[Railway volumes](https://docs.railway.com/volumes#provided-variables)

The local auth API accepts `localhost` and `127.0.0.1` on the selected port.
For each API write, the `Origin` header must match the host used for that
request. Use the sign-in form to open the FastAPI practice page.
See the [API contract](history-api.md#endpoints) for server routes
and [Practice History](../practice/progress.md#import-export-and-sync) for browser sync.

### Git hooks

`task setup` installs the tracked hooks into Git's hooks directory. Run
`sh scripts/install-hooks.sh` after a hook changes. The installer preserves
existing custom hooks and asks for integration if it finds one.

- **Pre-commit** blocks direct commits to `main` and checks staged whitespace
  and JavaScript, Python and JSON syntax.
- **Pre-push** runs `task check:fast` against a temporary archive of the commit
  being pushed, with the checkout's npm dependencies. Tag pushes and branch
  deletions skip these checks.

## Checks and release

See [Testing](testing.md) for checks and [Release from GitHub](../operations/railway.md#release-from-github)
for deployment. Run push through `mise exec -- git push` if the shell does not
activate the repository toolchain.

## Asset sources

Keep credits and licenses beside the assets. The
[guide recordings](../../assets/drums/README.md) and [VexFlow bundle](../../assets/vendor/vexflow/README.md)
have their own source and regeneration instructions.
