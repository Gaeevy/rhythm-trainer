# Development

## Setup

[Run locally](../README.md#run-locally). For checks, initialize
[fnm](https://github.com/Schniz/fnm) and use the Node version in
[`.node-version`](../.node-version).

```sh
fnm install
fnm use
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
sh scripts/install-hooks.sh
```

The lint command uses Ruff from `.venv` when present. Chrome is required for
browser checks. npm and Python dependencies are development tools.

### Git hooks

Run `sh scripts/install-hooks.sh` once per clone and again after a hook changes.
The installer copies the tracked hooks into Git's hooks directory so they also
run after branch switches. Integrate an existing custom hook before installing.

- **Pre-commit** blocks direct commits to `main` and checks the staged files
  for whitespace errors and JavaScript, Python and JSON syntax errors.
- **Pre-push** runs the fast checks from a temporary copy of each branch tip
  being pushed. It uses the checkout's npm dependencies and automatically uses
  `.venv` when present. For tips that predate the hook, it runs `npm test`.
  Tag pushes and branch deletions skip these checks. CI runs the HTTP and
  Chrome checks on PRs and on `main`.

## Checks

| Change | Check |
| --- | --- |
| JavaScript or Python source | `npm run lint` runs ESLint and Ruff. Use `npm run lint:js` or `npm run lint:python` to run one linter. |
| Code or lessons | `npm test` generates the catalog and runs Node unit and integration tests. To rerun one file after generating the catalog, use `node --test test/practice-progress.test.js`. |
| Fast verification before a push | `npm run check:fast` runs the linters and Node tests. |
| Python tooling, catalog or packaging | `npm run test:tools` runs Python tests, including a real HTTP server on `127.0.0.1`. |
| Dynamic Stability UI | `npm run test:browser -- --stability-only` checks the Score card, storage and narrow layout. |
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
Dynamics reuses the bar-age weights. Each matched MIDI hit with a target
contributes one opportunity, worth one point when it meets the target. The
projection records the same opportunities per pad for the **Dyn** column. Timing
already accounts for misses and extras. When dynamics has samples, the overall
score is 80% of the existing timing/consistency blend plus 20% dynamics.
Trends compare against the history excluding the last eight bars, require 16
completed bars and use a ±3-point threshold.

[Dynamic Stability](../src/stability.js) uses the matched MIDI velocity
of consecutive expected notes per instrument and prescribed dynamic.
For velocity difference `d`, pair quality is `exp(-0.5 * (d / 15)**2)`.
Each eligible pair belongs to the bar of its second note, including across
loops. A miss or unavailable velocity breaks the chain. Start creates a new
Assessment, and assessment configuration changes end the current session.
The Stability projection caches finalized bar sums and pair counts and
extends weighted prefixes as bars close. A delayed correction can affect
the pair ending at the corrected note and the pair ending at its next
comparable note. The projection updates the affected bars and their prefixes.

Live Stability uses the same eight-bar half-life, applied to quality sums
and pair counts. Session Stability weights each pair equally. Both require
eight actual pairs for the requested score, either pooled or per instrument.
Available Stability gives `0.90 * priorOverall + 0.10 * stability`. The
weight, width and minimum are experimental defaults in `DEFAULT_STABILITY`.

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

`npm run build` validates lessons and recreates `_site/` with runtime assets and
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
hits and extras have no velocity category. Scoring version 2 adds live and
whole-session Stability scores and effective configuration, pair counts
and quality sums. The aggregates retain totals by instrument and prescribed
dynamic. Older records load with `null` Stability scores.

[History](../src/session-history.js) stores `{ version: 1, sessions: [...] }`
under `rhythm-trainer.history.v1`. Each record has a session ID, lesson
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
that revision.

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
history once per session. A pending session remains in memory after a write
failure and is included in exports. History imports validate before writing.
A save rereads storage to pick up completed writes from other tabs. Concurrent
writes from separate tabs can race because localStorage has no transaction
across read and write. The legacy Score card record remains separate because
it has no reliable practice date, track configuration or detailed statistics.

See [Checks](#checks) for the focused Practice Progress and Live Mastery Meter suite.
