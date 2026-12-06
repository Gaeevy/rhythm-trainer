# Development

Static HTML/CSS and JavaScript ES modules run the app. Python's standard library
serves files, discovers lessons and packages GitHub Pages assets.

## Setup

Run `python3 scripts/site.py` and open localhost in Chrome. Stop with Ctrl+C.
For checks, initialize [fnm](https://github.com/Schniz/fnm) and use the pinned Node:

```sh
fnm install
fnm use
npm ci
```

Chrome is required for Playwright browser checks. npm dependencies are development tools.

### Git hooks

Run `sh scripts/install-hooks.sh` once per clone. The installer copies the
tracked pre-commit hook into Git's hooks directory so it works across branch
switches, including on branches that predate the hook. Run it again after
editing the tracked hook.

The hook blocks direct commits to `main` and checks staged changes for
whitespace errors and JavaScript syntax errors. Use a feature branch and run
the checks below before opening a PR.

## Checks

```sh
npm test
npm run test:tools
npm run test:browser
```

Node tests cover data, timing, assessment, audio, notation and settings. Python
tests cover discovery/packaging. Browser checks serve the Pages artifact at `/`
and `/rhythm-trainer/`, using disposable Chrome profiles and simulated MIDI.
They retain native audio clocks/timers. Physical checks are listed in
[Practice](practice.md#timing-and-saved-settings).

The [browser runner](../scripts/browser-smoke.mjs) loads scenarios from
[`scripts/browser/`](../scripts/browser/). Shared input/clock/setup helpers live
in `helpers.mjs`; `server.mjs` serves the artifact. Focused checks append
`-- --polish-only`, `-- --analytics-only`, `-- --cleanup-only`,
`-- --notehead-motion-only`, `-- --notation-feedback-only`,
`-- --lesson-menu-only` or `-- --notation-coverage` to `npm run test:browser`.
All modes check both mounts; the full suite is the release check.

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
| Keyboard / MIDI | [input.js](../src/input.js), [midi.js](../src/midi.js), [kit profile](../config/drumkits/mps-850.json) |
| Saved controls | [practice-settings.js](../src/practice-settings.js) |
| Lesson validation / notation conversion | [lesson.js](../src/lesson.js), [model.js](../src/notation/model.js), [rhythm.js](../src/notation/rhythm.js) |
| Engraving rules / staff positions | [engraving-rules.js](../src/notation/engraving-rules.js), [drum-key.js](../src/notation/drum-key.js) |
| Engraving / displayed bars / following | [renderer.js](../src/notation/renderer.js), [bar.js](../src/notation/bar.js), [view.js](../src/notation/view.js) |
| Labels / timing constants | [instruments.js](../src/instruments.js), [music-time.js](../src/music-time.js) |
| Server / catalog / packaging | [site.py](../scripts/site.py) |

The Web Audio clock schedules playback. Original input timestamps convert to
that clock for assessment. The score and analytics consume the same results.
The [lesson catalog](../src/lesson-catalog.js) indexes the generated entries for
the picker, previous and next buttons, and saved lesson selection. It resolves
the lesson URL and validates the fetched JSON.
`loadLesson()` guards asynchronous success, failure and cleanup with a request
counter, so stale requests cannot replace the active lesson or its controls.
Its `finally` block refreshes lesson navigation after loading succeeds or fails.

Start in Backing track mode reads a prepared file relative to its lesson JSON.
A missing or invalid file leaves transport stopped and retryable. A decoded WAV
loops in Web Audio from the shared origin at the selected practice tempo. One
buffer source runs for the session, so timer delays cannot skip a WAV repeat.
MIDI keeps its file resolution, and Program Change and channel pitch bends
stay attached to the affected notes. The generator uses lesson ticks. Playback
converts both sets of pitched events to the Web Audio clock and repeats them
from the same origin as the guide drums. Assessment and the score follow the
drum lesson.

In generated piano backing, chords play at the start of each bar
and at each chord change. A short accent uses the chord active at its tick. A
change on the accent tick plays once at chord-change strength. Note durations end by
the next piano onset or bar boundary. If each repeat of the backing cycle
starts at the same drum phase, the accent follows the last eligible offbeat kick
in the second half of that drum bar, at least a sixteenth before its end.
Otherwise, or with no eligible kick, it plays on the offbeat after beat three
using the lesson's straight or swing feel. Straight guitar and bass backing
uses a chromatic approach to the next bass root, including across the loop.
All backing audio uses the same mixer gain and source cancellation.

`NotationView` caches engraving and retains six rows of independent bar copies.
`resetSession()` clears feedback/displayed bars while retaining templates;
`clearBars()` clears displayed geometry. Lesson/viewport changes invalidate
engraving; instrument toggles refresh feedback. The Drum key loads when opened
and is reused until the lesson changes; closing/reopening retries a failed load.
Session history remains in memory even as older displayed rows are recycled.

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
Trends compare against the history excluding the last eight bars, require 16
completed bars and use a ±3-point threshold.

`completedBarCount()` uses elapsed audio time, latency offset and a cached
`barClosingDelay()` for late windows crossing bar ends, with an inclusive late
boundary. Advance assessment before computing scores. `resultBar()` assigns
matched/missed results to their expected bar and extras to corrected input time.
`AnalyticsView` refreshes on assessment/bar changes or corrections in completed
bars. Unfinished-bar input waits for completion. Projection work scales with
session length at refresh points. [Tests](../test/analytics.test.js) cover these
boundaries and weighted examples.

## Notehead timing feedback

[bar.js](../src/notation/bar.js) translates an SVG wrapper around each cloned
notehead, preserving VexFlow transforms, stems/beams, anchors and cached templates.
Each displayed bar copy owns its feedback. Only changed results update the DOM.
The visual offset is bounded by engraving gaps and SVG edges; it never feeds
back into timing or scoring. Scale/caps live in [feedback.js](../src/notation/feedback.js)
and `bar.js`; animation values live in [style.css](../style.css).

Severe and missed animations run once for newly displayed results. Reconstructed
historical feedback retains its final appearance without replay. A delayed
correction cancels missed styling. Reduced motion preserves static feedback.
Extras map corrected hit times through `markerX()` and use VexFlow-derived
`staffYs`, including instruments silent in that bar. Retain live overlay nodes
when adding extras so their fades continue; reconstruction uses remaining lifetime.
The update loop bounds overlays to six recent extras total, three per bar.
[Feedback tests](../test/notation-feedback.test.js) and browser scenarios cover
independent offsets, fixed stems, corrections, reconstruction and reduced motion.

## Notation layout

`lessonNotation()` in [model.js](../src/notation/model.js) validates the lesson
and selects its voice strategy. A *voice* groups notes and rests with shared
stems and beams. [rhythm.js](../src/notation/rhythm.js) writes each beat on its
rhythmic grid. Layout candidates share the lesson's note references. Each
candidate groups references and triplet hints by voice and beat before conversion.
After selection, [engraving-rules.js](../src/notation/engraving-rules.js)
resolves shared beams, rest visibility, hi-hat marks and triplet placement.
The renderer takes the resulting bar, including its index for marker coordinates.

| `convertLesson()` strategy | Result | Selection |
| --- | --- | --- |
| `default` | Cymbals up; drums/pedal down | Try first |
| `separateTuplets` | Hinted instruments use independent voices | Default grids conflict |
| `combined` | One downward-stem voice | Default succeeds and all played cymbal notes are eighths or shorter |

Keep a combined candidate only if it converts and adds no rests. A played
quarter-note cymbal anywhere protects the entire lesson from combining, keeping
ride and offbeat snare rhythms independent. Silent rests do not trigger that
protection. Layout depends on rhythm. Keep policy in `lessonNotation()`.

In a Swing lesson that uses the default two voices, a cymbal triplet can join
the drums on the same grid when their hits occupy complementary slots and
together fill the group. The resulting triplet has one beam and one number.
The cymbal voice keeps an invisible rest for that interval and retains its
independent rhythm elsewhere.

Every strategy preserves original performance ticks and note identities.
Only `NotationError` permits another layout attempt. Other errors propagate.
[Regression tests](../test/notation.test.js)
cover dense grooves, quarter-ride protection in both feels, incompatible grids,
tuplets and identity preservation.

### Durations and beams

`writeBeat()` uses the longest aligned binary value that fits before the next
hit or the end of the current beat or half-beat section. Onsets at 0/48/72
become an eighth and two sixteenths in one beam group. Leading gaps remain
rests. Explicit triplet slots stay literal. After writing the beats,
`compactRests()` merges aligned quarter rests into half-bar or full-bar rests.
Beams group by beat or tuplet. Shared voices use lighter downward stems and beams.
VexFlow's `beamWidth` sets thickness.

In Swing, complete triplets keep one beam across pad changes. Other beam groups
keep a pad in common across their hits, so a simultaneous hit on an extra pad
can share the beam. Simultaneous hits in one voice share a stem. Triplet brackets
and numbers align above the staff. Overlapping triplets keep their voice
placement. Sticking cues use a fixed baseline below the staff.
Simultaneous cues read from the highest pad to the lowest. Each bar marks every
open hi-hat and the first closed hi-hat in each run.

Trailing quarter-or-longer rests and full-bar rests in an inactive voice are
hidden when another voice plays during the interval. The same rule hides
quarter rests before a crash in an upper voice. Eighth rests before a crash sit
higher to clear the lower voice. In Swing, a rest of at least one beat also
hides when another voice plays through its entire duration. A swung eighth
rest before an offbeat entrance hides if another voice plays on the beat. A
rest shared by all voices appears once. Empty triplet slots remain visible.
Hidden rests retain their durations and engraving anchors to preserve bar
totals and marker timing. Layout selection compares rests before hiding.

## Packaging and release

`npm run build` validates lessons and recreates `_site/`. It packages runtime
assets and notices. `generated/lesson-catalog.js` and `_site/` are ignored outputs.
Catalog IDs, folder order and JSON authoring are defined in [Lessons](lessons.md).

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

Keep [recording credits/licenses](../assets/drums/README.md) and
[VexFlow/font sources](../assets/vendor/vexflow/README.md) beside their assets.
Guide recordings load/decode before scheduling; failure leaves Start stopped
with a retryable error. Preserve metronome synthesis, hi-hat choking and cancellation.
Optional regeneration uses `python3 scripts/prepare_samples.py`, Python's standard
library and macOS `afconvert`.
