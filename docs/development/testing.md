# Tests, code map and packaging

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
[real-kit checks](../practice/controls.md#timing-and-saved-settings) for timing and sound.

Cover the relevant boundaries, including triplets and thirty-seconds,
simultaneous or duplicate hits, misses and extras, latency, loop edges,
disabled tracks and restart.

The [browser runner](../../scripts/browser-smoke.mjs) loads scenarios from
[`scripts/browser/`](../../scripts/browser/). Shared input/clock/setup helpers live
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
| Controls / session coordination | [app.js](../../src/app.js), [lesson-picker.js](../../src/lesson-picker.js), [tempo.js](../../src/tempo.js), [volume.js](../../src/volume.js), [slider-keys.js](../../src/slider-keys.js) |
| Lesson groups / navigation / loading | [lesson-catalog.js](../../src/lesson-catalog.js) |
| Audio scheduling / sounds | [playback.js](../../src/playback.js), [audio.js](../../src/audio.js) |
| Backing files and generated notes | [backing-file.js](../../src/backing-file.js), [backing-midi.js](../../src/backing-midi.js), [backing.js](../../src/backing.js) |
| Input timestamps / assessment | [clock.js](../../src/clock.js), [assessment.js](../../src/assessment.js) |
| Scores / panel | [analytics.js](../../src/analytics.js), [analytics-view.js](../../src/analytics-view.js) |
| Saved Score card | [practice-session.js](../../src/practice-session.js) |
| Detailed practice history | [session-summary.js](../../src/session-summary.js), [session-history.js](../../src/session-history.js) |
| Progress and activity | [practice-progress.js](../../src/practice-progress.js), [practice-progress-view.js](../../src/practice-progress-view.js) |
| Keyboard / MIDI | [input.js](../../src/input.js), [midi.js](../../src/midi.js), [kit profile](../../config/drumkits/mps-850.json) |
| Saved controls | [practice-settings.js](../../src/practice-settings.js) |
| Lesson validation / notation conversion | [lesson.js](../../src/lesson.js), [model.js](../../src/notation/model.js), [rhythm.js](../../src/notation/rhythm.js) |
| Engraving rules / staff positions | [engraving-rules.js](../../src/notation/engraving-rules.js), [drum-key.js](../../src/notation/drum-key.js) |
| Engraving / displayed bars / following | [renderer.js](../../src/notation/renderer.js), [bar.js](../../src/notation/bar.js), [view.js](../../src/notation/view.js) |
| Labels / timing constants | [instruments.js](../../src/instruments.js), [music-time.js](../../src/music-time.js) |
| Server / catalog / packaging | [site.py](../../scripts/site.py) |

`loadLesson()` uses a request counter to guard async success, failure and
cleanup. The active request refreshes lesson navigation even if loading fails.

## Packaging and release

`task build` validates lessons and recreates `_site/` with runtime assets and
notices. The build owns that directory and `generated/lesson-catalog.js`.

The generated index uses a relative base URL to `runtime/<content-hash>/`.
All runtime assets share that path, preventing new HTML from mixing cached
assets from another release. Local serving disables caching; cached HTML still
requires normal revalidation.

Both [Pages](../../.github/workflows/pages.yml) and [backend](../../.github/workflows/backend.yml)
workflows check PRs and pushes to `main`. Pages tests a static build and publishes
it on `main`; backend tests the FastAPI build and Docker recovery. After approval,
merge, wait for CI and verify deployment using the [Railway runbook](../operations/railway.md).
Record verification in the PR or handoff.
README screenshots in `docs/images/` show simulated input in the actual app;
refresh them after major UI changes.

See [Backups and recovery](../operations/backups.md) for database snapshots and restoration.
