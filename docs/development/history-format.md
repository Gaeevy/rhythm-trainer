# Practice history format

## Practice history

[Session summaries](../../src/session-summary.js) use the same canonical
assessment results as the Score card. They retain the final live scores
and use equal bar weights for the whole-session scores. Timing is pooled
pad quality before the consistency and dynamics blends. Unavailable scores
are `null`. Per-instrument timing errors include the signed sum, absolute
sum, squared sum and match count. Matched MIDI hits contribute velocity
counts, sums, squared sums and extrema by their expected dynamic. Keyboard
hits and extras have no velocity category. Scoring version 4 uses Dynamics
algorithm 3 with a normal stroke objective, its tolerance and width.
A numeric target is stored at `assessment.dynamicsByInstrument.snare.baseVelocity`.
An absent field means no base target. New sessions record the effective
normal tolerance in MIDI units in `dynamics.normalTolerance` (zero without a target). Version 3 keeps Dynamics algorithm 2.
Both use Stability algorithm 2 with the recorded width and weight. New `dynamics` aggregates
contain the applicable objectives per instrument, their evaluation counts
and quality sums, and the scoring defaults. `assessment.dynamicsByInstrument`
records the effective velocity thresholds. Binary target counts describe
absolute note targets only. New `stability` aggregates contain window and
scoring defaults, plus evaluation counts and quality sums globally, by
instrument and by prescribed category. Scoring version 2 records retain
their pair counts and scores. Scoring version 1 records can lack Stability.
History keeps velocity aggregates and practice durations across versions.

### Session records

[Static history](../../src/session-history.js) stores the v1 envelope under
`rhythm-trainer.history.v1` in localStorage. Each record has a session ID, lesson
identity and revision, timestamps and local practice date, BPM, active,
assessed and logged durations, date splits, completed bars and loops, track
configuration, input mode, stop reason, scoring version and effective
assessment settings. Performance fields are `liveScores`, `sessionScores`,
`counts` and `instruments`. New records also store `mastery` with its policy
version, eligibility, achievement timestamp, final and peak progress, and
qualifying and losing bar durations. The losing duration includes bars with
expected notes and zero matches. The history envelope stays at version 1 and
accepts older records without `mastery`.

### Swing Generator

[Generated sessions](../practice/controls.md#swing-generator) use
`lessonId` = `swing-generator-s{snareHits}-k{kickHits}-b{changeEveryBars}`
and `lessonRevision` = `swing-eighths-v1`. The seed stays outside both keys.
The optional `generator` object records `type: "swing"`, `version: 1`,
`subdivision: "swing-eighths"`, the three integer settings, `bars: 256`
and a 32-bit unsigned `seed`. Only the in-memory loop exceeds the 32-bar
limit for lesson files.

For v1, pass `session.generator` and `session.generator.seed` to
[`generateSwing`](../../src/swing-generator.js) to reconstruct the expected
notes. Use `completedBars` and `enabledInstruments` for the assessed portion.
History stores aggregate results. It cannot reconstruct individual hits.
Keep the v1 sequence reproducible when changing generation rules. Use a new
generator version for changed sequences and a new revision for incompatible
mastery criteria.

### Free play

The v1 envelope also accepts timer records with the reserved `lessonId`
`free-play` and revision `free-play-v1`. They retain identity, timestamps,
BPM, stop reason, practice date and the local date split. Active and logged
duration both equal `endedAt - startedAt` in milliseconds and must be positive.
Assessed duration is zero. Omit scoring, mastery, bar, track and input data.
Older clients cannot import files that include these records.

### Pair offsets

Optional `coordination` version 1 stores a list of instrument pairs for
the [session report](../practice/progress.md#session-report). Each pair has
ordered `instruments`, `beats` keyed by beat number, and an offset histogram.
The offset is the second hit time minus the first in milliseconds.
Beat totals store expected and matched counts, signed and absolute sums,
sum of squares, count within ±20 ms and summed consistency quality.
Histogram bins cover matched pairs in 10 ms steps centered at −50 through
+50 ms, with overflow in the end bins. No raw hits are required.
Missing or unsupported diagnostics leave the original scores usable.

### Timing detail

Scored sessions can include `timingDetail` version 1. Both summaries use
finalized bars only. They leave scoring, mastery and the v1 envelope unchanged.

- `byTick[instrument][tick]` groups expected positions across bars and loops.
  Keys are performance ticks modulo 384 (96 per beat). Each value has
  `expected`, matched `count`, signed `sum` (late positive), `absoluteSum`
  and `sumSquares` of timing errors in ms. Misses increase only `expected`.
  Extras have no expected tick.
- `blocks` runs in order from the first bar, eight bars per entry and any
  shorter final group. Each entry stores `bars`, `expected`, `matched`, `extra`,
  `simultaneousGroups`, `timing`, `consistency` and per-instrument `pads`
  scores. Scores use whole-session weighting within the block. Missing scores
  are null. Extras use the latency-corrected bar.

If the [record limit](history-api.md#write-limits) would be exceeded, omit
`blocks` first and then the whole detail if necessary. See
[session analysis](../operations/sessions-analysis.md#interpret-timing).

### Lesson revisions

The catalog revision hashes loop
length, meter, instruments, note ticks and effective dynamics. The meter uses the same value across [schema versions](../authoring/lessons.md#json-schema).
Titles, paths, groups, order, sticking and practice defaults are independent
of that revision. The [Dynamics v2 revision migration](../../config/dynamics-v2-lesson-revisions.json)
carries mastery from the original revision for each reviewed lesson ID at
its listed destination revision. The catalog stops supplying the alias when
a future edit changes the destination fingerprint. History records retain
their original revisions and scores.

### Durations

For scored lessons, **active duration** is elapsed audio time from the first practice bar to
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

### Local persistence

The live achievement contributes to lesson progression before finalization.
The app finalizes before changing assessment configuration and writes
history once per session. Both modes retain a session in memory if a write
fails and include that session in exports. Static mode rereads localStorage when
saving. Separate static tabs can still race during read and write. FastAPI
mode uses a durable queue and an IndexedDB history cache. The last Score
card uses separate local storage. [Browser sync](backend.md#browser-sync)

See [Checks](testing.md#checks) for the focused Practice Progress and Live Mastery Meter suite.
