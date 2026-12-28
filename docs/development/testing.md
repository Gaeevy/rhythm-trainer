# Tests, code map and packaging

## Checks

Run from the repository root with [pinned tools](setup.md#setup).
[Taskfile](../../Taskfile.yml) owns the commands shared by hooks and CI.

| Change | Check |
| --- | --- |
| Local links and headings | `task check:docs` checks inline links in the root guides, docs and assets. |
| Before push | `task check:fast` checks versions, links, Ruff formatting, ESLint, Ruff and Node tests. |
| Standard checks | `task check` adds pytest. Use `task format` to apply Ruff formatting. |
| Logic, catalog or packaging | `task test` runs both suites. Focus with `task test:js` or `task test:python -- test/test_site.py`. |
| Browser regression | `task test:browser:backend` runs all shared scenarios and synchronization against FastAPI. |
| Container release | [Docker and recovery](../operations/railway.md#rehearse-locally) |

For a focused run use `task test:browser:backend -- --progress-only`,
`--analytics-only`, `--compact-panel-only` or `--sync-only`. List options
with `task test:browser:backend -- --list`. The browser tests use Chrome.
`npm run test:browser -- --group practice` also runs the FastAPI suite.
For a PNG of each non-silent bar in `/tmp/rhythm-score-*.png`, run
`SCORE_SCREENSHOTS=1 task test:browser:backend -- --notation-coverage`.
The coverage loop activates lesson buttons directly between viewport
changes. The menu scenario tests pointer, touch and keyboard navigation.

Use unit tests for calculation boundaries. Use Node integration tests when
assessment, Score, progress or history need to agree. Use Chrome tests for
controls, rendering, storage across page loads and asset paths. Use
[real-kit checks](../practice/controls.md#timing-and-saved-settings) for timing and sound.

Cover the relevant boundaries, including triplets and thirty-seconds,
simultaneous or duplicate hits, misses and extras, latency, loop edges,
disabled tracks and restart.

The [browser runner](../../scripts/browser-smoke.mjs) loads scenarios from
[`scripts/browser/`](../../scripts/browser/). Each run uses a temporary FastAPI
build, a fresh SQLite database, disposable Chrome profiles, simulated MIDI
and native audio clocks. CI splits its scenarios into `--group practice`
(including synchronization) and `--group notation`.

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

## Lesson fixtures

Use one example per behavior in [local lessons](../../test/fixtures/lessons/).
The five cases cover velocity categories, triplet sticking, swing coordination,
a two-bar fill across the loop boundary and MIDI accompaniment in a nested
song group. Their IDs start with `test-`. [Local setup](setup.md#local-lessons)
explains how to restore them.

Keep historical cases in [regressions](../../test/fixtures/regressions/)
only when a test needs specific ticks, revisions, menu order or engraving.
The browser suite seeds its disposable database from this set.
[Legacy fixtures](../../scripts/fixtures/lessons.js) supply earlier schemas
and special rendering cases through mocked API responses. Keep fixture data
independent of Railway edits. Production builds exclude all three sets.

## Code map

| Area | Source |
| --- | --- |
| Controls / session coordination | [app.js](../../src/app.js), [lesson-picker.js](../../src/lesson-picker.js), [tempo.js](../../src/tempo.js), [volume.js](../../src/volume.js), [slider-keys.js](../../src/slider-keys.js) |
| Lesson groups / navigation / loading | [lesson-catalog.js](../../src/lesson-catalog.js) |
| Audio scheduling / sounds | [playback.js](../../src/playback.js), [audio.js](../../src/audio.js) |
| Backing files and generated notes | [backing-file.js](../../src/backing-file.js), [backing-midi.js](../../src/backing-midi.js), [backing.js](../../src/backing.js) |
| Input timestamps / assessment | [clock.js](../../src/clock.js), [assessment.js](../../src/assessment.js) |
| Scores / panel | [analytics.js](../../src/analytics.js), [analytics-view.js](../../src/analytics-view.js) |
| Session report | [coordination.js](../../src/coordination.js), [session-report.js](../../src/session-report.js) |
| Saved Score card | [practice-session.js](../../src/practice-session.js) |
| Detailed practice history | [session-summary.js](../../src/session-summary.js), [session-history.js](../../src/session-history.js) |
| Progress and activity | [practice-progress.js](../../src/practice-progress.js), [practice-progress-view.js](../../src/practice-progress-view.js) |
| Keyboard / MIDI | [input.js](../../src/input.js), [midi.js](../../src/midi.js), [kit profile](../../config/drumkits/mps-850.json) |
| Saved controls | [practice-settings.js](../../src/practice-settings.js) |
| Lesson validation / notation conversion | [lesson.js](../../src/lesson.js), [model.js](../../src/notation/model.js), [rhythm.js](../../src/notation/rhythm.js) |
| Engraving rules / staff positions | [engraving-rules.js](../../src/notation/engraving-rules.js), [drum-key.js](../../src/notation/drum-key.js) |
| Engraving / displayed bars / following | [renderer.js](../../src/notation/renderer.js), [bar.js](../../src/notation/bar.js), [view.js](../../src/notation/view.js) |
| Labels / timing constants | [instruments.js](../../src/instruments.js), [music-time.js](../../src/music-time.js) |
| Server / catalog / packaging | [app.py](../../backend/app.py), [lessons.py](../../backend/lessons.py), [site.py](../../scripts/site.py) |

`loadLesson()` uses a request counter to guard async success, failure and
cleanup. The active request refreshes lesson navigation even if loading fails.

## Packaging and release

`task build:backend` packages the frontend and notices in a new `_backend_site/`
directory. `npm run build` runs the same task. Set `OUTPUT` for a different
build path. If you launch the FastAPI factory with a custom build, set
`RHYTHM_TRAINER_SITE_DIR` to that directory. The catalog comes from the
[lesson API](../authoring/catalog.md#api).

The generated index uses a relative base URL to `runtime/<content-hash>/`.
All runtime assets share that path, preventing new HTML from mixing cached
assets from another release. Local and deployed builds use the same
[cache policy](backend.md#service-and-storage).

[CI](../../.github/workflows/ci.yml) runs checks, two Chrome jobs and a
container rehearsal on PRs and pushes to main. Add any new required job to
the `ci-passed` dependencies. The gate requires every dependency to succeed.
Railway tracks main with Wait for CI. Verify the [release](../operations/railway.md#release-from-github)
and record the deployed revision and verification in the PR or handoff.
README screenshots in `docs/images/` show simulated input in the actual app;
refresh them after major UI changes.

See [Backups and recovery](../operations/backups.md) for database snapshots and restoration.
