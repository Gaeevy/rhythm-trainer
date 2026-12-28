# Assessment and scoring

## Hit assessment

[Assessment](../../src/assessment.js) matches each instrument independently.
The maximum window is ±150 ms and stops at neighboring-note midpoints, including
across loop edges. Ties go to the earlier note. Each note matches once. Late
delivery of an original input timestamp can correct a miss. Mean absolute error
uses matched hits only. The default on-time tolerance is ±30 ms.

Keyboard input reserves Space for transport and ignores held keys, browser
shortcuts and input while typing or activating controls. MIDI uses distinct
closed, open and pedal hi-hat actions.

Matching uses pad and time. After a match, a note with a dynamics target can
receive a separate result from MIDI velocity. See [Dynamics](../practice/controls.md#dynamics).

## Practice analytics

[Scoring](../../src/analytics.js) projects canonical assessment results using full
precision; [Practice](../practice/controls.md#scores-and-trends) explains the displayed scores.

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
In drills with an explicit `practice.baseVelocity` field, including
Free mode, Dynamics and Stability each take 20% when available. The
timing and consistency blend takes the remainder.

Elsewhere, Dynamics takes 20% of the initial score when available.
Available Stability gives
`0.90 * priorOverall + 0.10 * stability`. With all four metrics available,
the effective weights are 50.4% Timing, 21.6% Consistency, 18% Dynamics and
10% Stability. Trends compare against the history ending eight bars
earlier, require 16 completed bars and use a ±3-point threshold.

At session end [pair diagnostics](history-format.md#pair-offsets) use the
same finalized groups and consistency width. Each instrument pair is
assessed independently, so a group of three with one miss still has one
measured pair. These diagnostics do not affect scoring or mastery.

### Velocity scoring

[Dynamics and Stability](../../src/dynamic-analytics.js) use finalized matched
MIDI results in expected note order. The expected note supplies the
category. Internally, `neutral` means a normal stroke. The hi-hat pedal,
keyboard hits, misses, extras and invalid velocities supply no observations.
The experimental defaults live in [dynamics.js](../../src/dynamics.js).

| Objective | Error passed to Gaussian quality | Width | When to evaluate |
| --- | --- | ---: | --- |
| Relative accent contrast | `max(0, 25 - (meanAccent - meanReference))` | 10 | Once per instrument per finalized bar, with at least four samples in each window and fresh samples in both |
| Absolute ghost control | `max(0, velocity - ghostMaxVelocity)` | 10 | Each matched ghost note |
| Normal snare target | `max(0, abs(velocity - baseVelocity) - normalTolerance)` | 4 | Each matched normal stroke with a base target |
| Absolute accent fallback | `max(0, accentMinVelocity - velocity)` | 10 | Each matched accent with a base target or on an accent-only pad |
| Dynamic Stability | Population standard deviation of recent velocities | 6 | Each matched stroke after its eligible group reaches eight samples |

With a numeric snare target, use the [derived limits](../practice/controls.md#base-velocity)
and absolute accent scoring in place of relative contrast on that pad.
At base 60 with 10% tolerance, normal strokes from 54 through 66 earn full
credit. Velocities 50 and 70 each earn about 61% credit.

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
Average the available normal, accent and ghost scores equally. Apply the same rule
per pad. Live Dynamics and Stability weight sums and counts by
`2 ** (-barAge / 2)`. The accent objective, ghost objective and Stability
each become unavailable after four completed bars without an evaluation at
the relevant scope. Whole-session scores use all observations with weight
one. The session Stability score is the average quality of local rolling
windows.

### Bar finalization

`completedBarCount()` uses elapsed audio time, latency offset and a cached
`barClosingDelay()` for late windows crossing bar ends, with an inclusive late
boundary. Advance assessment before computing scores. `resultBar()` assigns
matched/missed results to their expected bar and extras to corrected input time.
`AnalyticsView` refreshes on assessment/bar changes or corrections in completed
bars. Unfinished-bar scores wait for completion. The velocity display updates
from mapped MIDI input before assessment. [Recent dots](../practice/controls.md#dynamics)
are independent of scoring. Only the latest hit on a pad can update its
dot and tooltip with a verdict. Projection work scales with
session length at refresh points. [Tests](../../test/analytics.test.js) cover these
boundaries and weighted examples.

### Mastery meter

[MasteryMeter](../../src/mastery-meter.js) consumes each newly completed bar in
order. Scoring uses the same recency-weighted prefix that would have been
visible when that bar closed. Late corrections can update the displayed Score.
The meter uses the first assessment of each bar. It counts whole bars at the
session BPM and converts to seconds on demand. See the [practice guide](../practice/progress.md#practice-progress)
for qualification and the visible states.
