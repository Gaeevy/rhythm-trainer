# Development

## Setup

The repository pins Node.js, uv and Go Task in
[`.tool-versions`](../.tool-versions). On macOS, install mise with
`brew install mise`, then run `mise install` from the repository root. mise
reads this existing file and keeps each pinned tool in its own install
directory. Use `mise exec -- <command>` to run a command with these versions,
without changing your global PATH. asdf also reads `.tool-versions`.

uv installs the Python version in
[`.python-version`](../.python-version) into its managed runtimes. This file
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
edits to rebuild. Run `task dev:static` for the static development server
with live catalog generation and browser-local practice history. FastAPI
mode uses an account and syncs practice history. Create the local account
once before signing in. Use `task dev -- --port 8001` to choose another
port. [Account commands](#account-commands)

### Toolchain updates

Edit [`.python-version`](../.python-version) to change Python. Keep its major
and minor version aligned with `requires-python` in `pyproject.toml`, then
refresh `uv.lock` with `uv lock` when dependencies or the Python constraint
change. `task toolchain` checks the Python constraint and actual runtime
version and build. Edit [`.tool-versions`](../.tool-versions) for Node.js, uv
and Go Task. Both CI workflows use the
same [setup action](../.github/actions/setup-toolchain/action.yml) to read
the Node.js, uv and Go Task pins and run the same check. The image build
uses the Python pin from `.python-version` and the other pins from
`.tool-versions`. See
[the migration roadmap](backend-migration.md#target-architecture-and-repository).

### Local FastAPI service

Use a new build directory and an empty disposable database for the backend
Chrome scenarios. In the first terminal, start the service and note the test
database path.

```sh
test_db_dir=$(mktemp -d)
printf '%s\n' "$test_db_dir"
task dev -- --output _backend_site --db-dir "$test_db_dir"
```

Open a second terminal and pass that path to the browser runner. The runner
seeds synthetic accounts and rejects a database that already contains users.
Use a fresh build directory and database for each run. Add `--sync-only` for
the account and synchronization scenarios.

```sh
npm run test:browser -- --site _backend_site --backend-url http://127.0.0.1:8000/ --backend-db-dir TEMP_DB_DIR
```

FastAPI keeps local SQLite data in `.rhythm-trainer/rhythm-trainer.sqlite3`
across restarts. To isolate a test or a second local instance, create a
private directory outside the site artifact and pass `--db-dir DIR` to
`task dev --`. Tests and CI use temporary databases. FastAPI applies SQLite
migrations before serving requests. `/healthz` checks that the database and
expected schema are readable.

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
See the [API contract](backend-migration.md#storage-and-api) for server routes
and [Practice History](practice.md#practice-progress) for browser sync.

### Git hooks

`task setup` installs the tracked hooks into Git's hooks directory. Run
`sh scripts/install-hooks.sh` after a hook changes. The installer preserves
existing custom hooks and asks for integration if it finds one.

- **Pre-commit** blocks direct commits to `main` and checks staged whitespace
  and JavaScript, Python and JSON syntax.
- **Pre-push** runs `task check:fast` against a temporary archive of the commit
  being pushed, with the checkout's npm dependencies. Tag pushes and branch
  deletions skip these checks.

## Checks

| Change | Check |
| --- | --- |
| JavaScript or Python source | `task lint` runs ESLint and Ruff. `task format` formats Python source and tests with Ruff. |
| Code or lessons | `task test` runs the Node tests and all Python tests. `npm test` runs only the Node suite and regenerates the catalog. |
| Standard checks | `task check` verifies the toolchain, formatting, lint and all tests above. CI also runs the Chrome checks for each serving mode. |
| Python tooling, catalog or packaging | `npm run test:tools` runs the packaging and catalog tests, including a real HTTP server on `127.0.0.1`. |
| Dynamics and Stability UI | `npm run test:browser -- --analytics-only` checks the scores, notation, velocity markers, storage and layout. Use `--stability-only` for the focused Stability check. |
| Practice panel and velocity feedback | `npm run test:browser -- --compact-panel-only` checks sidebar and stacked layouts, pad score alignment, full-width meters, MIDI feedback and resets. |
| Practice Progress or Live Mastery Meter UI | `npm run test:browser -- --progress-only` runs the focused suite. Other browser suites are listed by `npm run test:browser -- --list`. |
| Browser regression or release | `npm run test:browser` runs the full suite on both mounts. Allow about seven minutes. |
| Docs only | Check links and examples. |

Use unit tests for calculation boundaries. Use Node integration tests when
assessment, Score, progress or history need to agree. Use Chrome tests for
controls, rendering, storage across page loads and asset paths. Use
[real-kit checks](practice.md#timing-and-saved-settings) for timing and sound.

Cover the relevant boundaries, including triplets and thirty-seconds,
simultaneous or duplicate hits, misses and extras, latency, loop edges,
disabled tracks and restart.

The [browser runner](../scripts/browser-smoke.mjs) loads scenarios from
[`scripts/browser/`](../scripts/browser/). Shared input/clock/setup helpers live
in `helpers.mjs` and `server.mjs` serves the artifact. Each run builds in its
own temporary directory and serves `/` and `/rhythm-trainer/` with disposable
Chrome profiles, simulated MIDI and native audio clocks. Use
`--mount /rhythm-trainer/` with a focused suite while debugging one mount. Omit
`--mount` for the final check. CI builds `_site` once and passes
`--site _site` so Chrome tests the artifact that Pages will deploy.

If Python or Playwright reports `EPERM` while binding to `127.0.0.1`, or Chrome
exits before the first scenario in a restricted environment, check permissions
for the local HTTP server and Chrome launch. Use the environment's approval
mechanism when those operations need permission.

After reselecting a lesson, wait for the requested ID and the enabled Start
control before measuring the score. The previous score can remain visible
during the fetch, and reselecting the same lesson keeps its ID during loading.

Browser assertions allow 0.25 ms for separately sampled native output-clock
anchors. Clock-conversion unit tests use exact values. This allowance belongs
only to the tests; assessment retains the original timestamps and tolerances.
Assessment updates before the score's next animation frame. Before reading
several noteheads in a browser test, wait for each expected feedback state;
one updated head does not guarantee that a later hit has rendered.

## Code map

| Area | Source |
| --- | --- |
| Controls / session coordination | [app.js](../src/app.js), [lesson-picker.js](../src/lesson-picker.js), [tempo.js](../src/tempo.js), [volume.js](../src/volume.js), [slider-keys.js](../src/slider-keys.js) |
| Lesson groups / navigation / loading | [lesson-catalog.js](../src/lesson-catalog.js) |
| Audio scheduling / sounds | [playback.js](../src/playback.js), [audio.js](../src/audio.js) |
| Backing files and generated notes | [backing-file.js](../src/backing-file.js), [backing-midi.js](../src/backing-midi.js), [backing.js](../src/backing.js) |
| Input timestamps / assessment | [clock.js](../src/clock.js), [assessment.js](../src/assessment.js) |
| Scores / panel | [analytics.js](../src/analytics.js), [analytics-view.js](../src/analytics-view.js) |
| Saved Score card | [practice-session.js](../src/practice-session.js) |
| Detailed practice history | [session-summary.js](../src/session-summary.js), [session-history.js](../src/session-history.js) |
| Progress and activity | [practice-progress.js](../src/practice-progress.js), [practice-progress-view.js](../src/practice-progress-view.js) |
| Keyboard / MIDI | [input.js](../src/input.js), [midi.js](../src/midi.js), [kit profile](../config/drumkits/mps-850.json) |
| Saved controls | [practice-settings.js](../src/practice-settings.js) |
| Lesson validation / notation conversion | [lesson.js](../src/lesson.js), [model.js](../src/notation/model.js), [rhythm.js](../src/notation/rhythm.js) |
| Engraving rules / staff positions | [engraving-rules.js](../src/notation/engraving-rules.js), [drum-key.js](../src/notation/drum-key.js) |
| Engraving / displayed bars / following | [renderer.js](../src/notation/renderer.js), [bar.js](../src/notation/bar.js), [view.js](../src/notation/view.js) |
| Labels / timing constants | [instruments.js](../src/instruments.js), [music-time.js](../src/music-time.js) |
| Server / catalog / packaging | [site.py](../scripts/site.py) |

`loadLesson()` uses a request counter to guard async success, failure and
cleanup. The active request refreshes lesson navigation even if loading fails.

## Hit assessment

[Assessment](../src/assessment.js) matches each instrument independently.
The maximum window is ±150 ms and stops at neighboring-note midpoints, including
across loop edges. Ties go to the earlier note. Each note matches once. Late
delivery of an original input timestamp can correct a miss. Mean absolute error
uses matched hits only. The default on-time tolerance is ±30 ms.

Keyboard input reserves Space for transport and ignores held keys, browser
shortcuts and input while typing or activating controls. MIDI uses distinct
closed, open and pedal hi-hat actions.

Matching uses pad and time. After a match, a note with a dynamics target can
receive a separate result from MIDI velocity. See [Dynamics](practice.md#dynamics).

## Practice analytics

[Scoring](../src/analytics.js) projects canonical assessment results using full
precision; [Practice](practice.md#scores-and-trends) explains the displayed scores.

```text
quality = exp(-0.5 * (errorMs / widthMs)**2)
weight = 2 ** (-barAge / 8)
pad score = 100 * sum(weight * quality) / sum(weight * opportunities)
overall = 0.70 * pooled pad score + 0.30 * consistency score
```

Timing width is 50 ms; consistency uses simultaneous-hit spread with width 25 ms.
Misses/extras contribute zero quality; an incomplete group contributes zero
consistency. Pads pool by weighted opportunities. Without simultaneous groups,
overall uses pads only. Missing samples are `null`; overall waits for the first
eligible group to finalize. The visual on-time band is independent of quality.
When Dynamics has samples, the overall score is 80% of the timing and
consistency blend plus 20% Dynamics. Available Stability gives
`0.90 * priorOverall + 0.10 * stability`. With all four metrics available,
the effective weights are 50.4% Timing, 21.6% Consistency, 18% Dynamics and
10% Stability. Trends compare against the history ending eight bars
earlier, require 16 completed bars and use a ±3-point threshold.

[Dynamics and Stability](../src/dynamic-analytics.js) use finalized matched
MIDI results in expected note order. The expected note supplies the
category. Internally, `neutral` means a normal stroke. The hi-hat pedal,
keyboard hits, misses, extras and invalid velocities supply no observations.
The experimental defaults live in [dynamics.js](../src/dynamics.js).

| Objective | Error passed to Gaussian quality | Width | When to evaluate |
| --- | --- | ---: | --- |
| Relative accent contrast | `max(0, 25 - (meanAccent - meanReference))` | 10 | Once per instrument per finalized bar, with at least four samples in each window and fresh samples in both |
| Absolute ghost control | `max(0, velocity - ghostMaxVelocity)` | 10 | Each matched ghost note |
| Absolute accent fallback | `max(0, accentMinVelocity - velocity)` | 10 | Each matched accent on an instrument with only accents |
| Dynamic Stability | Population standard deviation of recent velocities | 8 | Each matched stroke after its eligible group reaches eight samples |

For contrast, each instrument compares accents to its normal strokes if
present in the lesson, otherwise to its ghosts. The lesson determines the
objective before practice starts. Each contrast category and each Stability
group holds up to 12 observations. A Stability group comprises one instrument
and prescribed category, including both hands. Its standard deviation uses
`sqrt(max(0, sumSquares / count - (sum / count)**2))`. Every observation expires
at an age of eight finalized bars. Windows continue across loops and a new
Assessment starts empty. Transport stops on assessment configuration changes,
audio interruptions and changes to connected MIDI inputs. A delayed correction
of a finalized miss rebuilds the cached velocity projection so the correction
can affect subsequent windows.

Within an objective, pool quality sums and evaluation counts. Pool relative
contrast and absolute accent fallback into the accent score across instruments.
Average the available accent and ghost scores equally. Apply the same rule
per pad. Live Dynamics and Stability weight sums and counts by
`2 ** (-barAge / 2)`. The accent objective, ghost objective and Stability
each become unavailable after four completed bars without an evaluation at
the relevant scope. Whole-session scores use all observations with weight
one. The session Stability score is the average quality of local rolling
windows.

`completedBarCount()` uses elapsed audio time, latency offset and a cached
`barClosingDelay()` for late windows crossing bar ends, with an inclusive late
boundary. Advance assessment before computing scores. `resultBar()` assigns
matched/missed results to their expected bar and extras to corrected input time.
`AnalyticsView` refreshes on assessment/bar changes or corrections in completed
bars. Unfinished-bar scores wait for completion. The velocity display updates
from mapped MIDI input before assessment. It holds one hit per displayed pad,
and accepts target feedback only for the same hit. Projection work scales with
session length at refresh points. [Tests](../test/analytics.test.js) cover these
boundaries and weighted examples.

[MasteryMeter](../src/mastery-meter.js) consumes each newly completed bar in
order. Scoring uses the same recency-weighted prefix that would have been
visible when that bar closed. Late corrections can update the displayed Score.
The meter uses the first assessment of each bar. It counts whole bars at the
session BPM and converts to seconds on demand. See the [practice guide](practice.md#practice-progress)
for qualification and the visible states.

## Packaging and release

`task build` validates lessons and recreates `_site/` with runtime assets and
notices. The build owns that directory and `generated/lesson-catalog.js`.

The generated index uses a relative base URL to `runtime/<content-hash>/`.
All runtime assets share that path, preventing new HTML from mixing cached
assets from another release. Local serving disables caching; cached HTML still
requires normal revalidation.

The [Pages workflow](../.github/workflows/pages.yml) checks PRs and deploys
successful `main` builds. After release approval: commit/push, open a PR, wait
for checks, merge, wait for Pages, then verify the live lesson list, notation,
keyboard/MIDI, mixer and console. Record verification in the PR or handoff.
README screenshots in `docs/images/` show simulated input in the actual app;
refresh them after major UI changes.

The [Railway runbook](railway.md) covers the production image, local
container rehearsal, backups and recovery. Follow its
[GitHub release procedure](railway.md#release-from-github) after cutover.

## Asset sources

Keep credits and licenses beside the assets. The
[guide recordings](../assets/drums/README.md) and [VexFlow bundle](../assets/vendor/vexflow/README.md)
have their own source and regeneration instructions.

## Practice history

[Session summaries](../src/session-summary.js) use the same canonical
assessment results as the Score card. They retain the final live scores
and use equal bar weights for the whole-session scores. Timing is pooled
pad quality before the consistency and dynamics blends. Unavailable scores
are `null`. Per-instrument timing errors include the signed sum, absolute
sum, squared sum and match count. Matched MIDI hits contribute velocity
counts, sums, squared sums and extrema by their expected dynamic. Keyboard
hits and extras have no velocity category. Scoring version 3 records
Dynamics algorithm 2 and Stability algorithm 2. New `dynamics` aggregates
contain the applicable objectives per instrument, their evaluation counts
and quality sums, and the scoring defaults. `assessment.dynamicsByInstrument`
records the effective velocity thresholds. Binary target counts describe
absolute note targets only. New `stability` aggregates contain window and
scoring defaults, plus evaluation counts and quality sums globally, by
instrument and by prescribed category. Scoring version 2 records retain
their pair counts and scores. Scoring version 1 records can lack Stability.
History keeps velocity aggregates and practice durations across versions.

[Pages history](../src/session-history.js) stores the v1 envelope under
`rhythm-trainer.history.v1` in localStorage. Each record has a session ID, lesson
identity and revision, timestamps and local practice date, BPM, active,
assessed and logged durations, date splits, completed bars and loops, track
configuration, input mode, stop reason, scoring version and effective
assessment settings. Performance fields are `liveScores`, `sessionScores`,
`counts` and `instruments`. New records also store `mastery` with its policy
version, eligibility, achievement timestamp, final and peak progress, and
qualifying and losing bar durations. The losing duration includes bars with
expected notes and zero matches. The history envelope stays at version 1 and
accepts older records without `mastery`. The catalog revision hashes loop
length, meter, instruments, note ticks and effective dynamics. Titles, folder paths,
sticking, default BPM, Target BPM and `stabilityTracks` are independent of
that revision. The [Dynamics v2 revision migration](../config/dynamics-v2-lesson-revisions.json)
carries mastery from the original revision for each reviewed lesson ID at
its listed destination revision. The catalog stops supplying the alias when
a future edit changes the destination fingerprint. History records retain
their original revisions and scores.

**Active duration** is elapsed audio time from the first practice bar to
Stop, rounded to milliseconds. **Assessed duration** is the number of
completed assessment bars times the bar duration, rounded to milliseconds
and limited to the active duration. **Logged duration** is the sum of those
bar intervals with at least one matched note or extra hit. A match belongs
to its expected bar and an extra to the bar at its latency-corrected time.
Intervals use rounded offsets from the audio origin so rounding does not
accumulate per bar. Intervals end at the assessed duration at the latest.
Split them at local midnight and persist the date totals so changing time
zones later leaves the recorded practice dates intact. Sessions count once
on each date with a nonzero contribution. Lesson totals and calendar totals
use the same logged duration.

The live achievement contributes to lesson progression before finalization.
The app finalizes before changing assessment configuration and writes
history once per session. Both modes retain a session in memory if a write
fails and include that session in exports. Pages rereads localStorage when
saving. Separate Pages tabs can still race during read and write. FastAPI
mode uses a durable queue and an IndexedDB history cache. The last Score
card uses separate local storage. [Authentication and synchronization](backend-migration.md#authentication-and-synchronization)

See [Checks](#checks) for the focused Practice Progress and Live Mastery Meter suite.
