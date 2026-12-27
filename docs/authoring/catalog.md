# Manage the FastAPI lesson catalog

Use the [lesson schema](lessons.md#json-schema) and [naming rules](lessons.md#add-a-lesson)
for new JSON files. Start [the local service](../development/setup.md#setup) and
use the username from [account setup](../development/setup.md#account-commands).
The CLI defaults to `http://localhost:8000`. For another service add
`--origin https://your-host` before the command. Each invocation prompts for
the password, prints JSON to standard output when available and signs out.

```sh
task lessons -- --user owner list
task lessons -- --user owner get test-dynamics > dynamics.json
```

For a new lesson, edit a copy and set a new ID and an unused order in its
group. To change an existing lesson, keep its ID. Update replaces the entire
document. Get a fresh copy first to avoid overwriting someone else's edits.

```sh
task lessons -- --user owner add my-drill.json
task lessons -- --user owner update my-drill.json
task lessons -- --user owner archive my-drill
task lessons -- --user owner restore my-drill
task lessons -- --user owner export > catalog.json
```

Reload the practice page to see changes. Archiving hides a lesson and frees
its position. It keeps the ID, settings and practice history. If the position
is taken, update the archived lesson with a free position before restoring it.
The export lists every lesson as `{archived, path, lesson}`. Use the nested `lesson`
object for an individual update. The export excludes MIDI files and history.

## API

All routes start with `/api/v1/lessons`. Use a signed-in session and the
[configured origin](../development/backend.md#authentication) for writes.
The operator-created owner (user ID 1) can edit and export the shared catalog.

| Method and path | Result |
| --- | --- |
| `GET` collection | Active catalog in group and practice order |
| `GET /{id}` | Active lesson JSON. Optional `?digest=` checks the catalog's `contentHash` |
| `POST` collection | Create a v3 lesson, returning 201 |
| `PUT /{id}` | Replace a v3 document, retaining archive status and asset location |
| `PATCH /{id}` | Send `{"archived":true}` or `{"archived":false}`, returning 204 |
| `GET /export/all` | Owner export including archived lessons |

Send UTF-8 `application/json` up to 256 KiB. Use integer literals for numbers.
Invalid lessons return 422. Duplicate IDs, active positions, a stale digest
or archiving the last active lesson return 409.

Production starts with an empty catalog on a new volume. SQLite owns the
catalog across deployments. Use the CLI to publish changes. See
[local lessons](../development/setup.md#local-lessons) for development data.

## Backing assets

Place new `backing.midi` files under `assets/backing/<group>/` before deploying.
The catalog `path` retains the original group and JSON filename as a logical
location. Its parent directory resolves MIDI references even after moving a
lesson to another menu group. Keep referenced clips in future builds.
