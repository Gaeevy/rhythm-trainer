# Jazz Paradiddles, MIDI dynamics and session summaries

The six commits on 2026-12-13 added **80 playable Jazz Paradiddles lessons**
and MIDI dynamics practice. The [curriculum](../jazz-paradiddles.md) explains
the lesson order and practice targets. Stage 01 is the foundation practice
plan. Stages 02–06 have 16 lessons each.

| Commit | Change |
| --- | --- |
| `687d6b2` | Added the two-bar snare triplet exercise at 02 in the original Swing: Jazz paradiddles series and added dynamics scoring. |
| `9017fb0` | Added Stage 02, Swing Paradiddles, and per-pad velocity thresholds. |
| `2a878f2` | Added Stage 03, Six-note Rudiments. |
| `c82748c` | Added Stage 04, Jazz Ride and Comping. |
| `d862504` | Added Stage 05, Triplet Displacement. |
| `ec05835` | Added Stage 06, Musical Application, and 32-bar support for version 2 lessons. |

## Lessons and notation

- The original triplet exercise fits three complete paradiddle cycles into
  two bars. The existing lessons in its series moved down one position and
  kept their IDs, timing and saved tempos. Adding the new curriculum folder
  also preserved the app's original default lesson.
- **Stage 02** moves from straight eighths to swing, accents, foot
  independence and fills. Straight to Swing writes out the swung bars as
  triplets with middle rests, preserving the quarter-note pulse.
- **Stage 03** adds continuous six-note patterns and accented triplets.
  Switching Lead leaves the final triplet slot of each bar empty to avoid
  three consecutive strokes by the same hand when changing leads.
- **Stage 04** holds the ride pattern steady through continuous triplets,
  sparse comping and eight-bar phrasing. Moving a stroke from snare to bass
  drum preserves the triplet stream. Other lessons deliberately place hits
  on different pads at the same time.
- **Stage 05** carries the eight-note sticking across barlines on the
  32-tick triplet grid. Fixed accent phases repeat every four triplet
  notes. Moving phases preserve the change in spacing at the barline.
  Phrase Entry and Swing Fill restart the sticking at the written entrance.
  Tom accents replace the source snare stroke. Trading Fours returns from
  four bars of soloing to four bars of swing.
- **Stage 06** uses fills, motifs and trading to build eight-bar, blues
  and AABA studies. The full 32-bar AABA fits the version 2 schema and
  keeps a bounded score window. The final lesson uses a fixed reference
  study. The [free practice guide](../jazz-paradiddles.md#free-practice-after-0616)
  uses the same sixteen-bar form outside strict scoring.

## Dynamics and feedback

Matching uses pad and timing, then evaluates MIDI velocity against the
note's dynamics target. Dynamics contributes 20% of the overall score once
the session has measurable dynamics. The original Jazz paradiddles 01
marks snare accents and uses a lesson instruction for the quiet strokes.
Explicit ghost notes use parentheses. Lessons with both quiet and neutral
bars mark only the quiet strokes. Per-pad thresholds let the snare, toms
and bass drum use different velocity ranges. Sticking, evenness in neutral
bars and phrase-level intensity remain listening and technique checks.
See the [practice guide](../practice.md#dynamics) and
[lesson format](../lessons.md#dynamics).

## Verification

The final build passed 206 JavaScript tests and seven catalog and build
tests. Chrome checks covered lesson selection and engraving at both the
root and GitHub Pages paths. With simulated MIDI, a complete AABA chorus
at 100 BPM took 76.8 seconds, scored 100 and returned to the next downbeat.
Checking sound balance and usable velocity thresholds on the physical
MPS-850 remains a real-kit check.

## Last practice session

The Score card now shows a practice timer and restores a saved score and
duration for the selected lesson. Session summaries use a separate
storage key per lesson. The app writes them when playback stops and
starts a new score and timer once audio starts successfully. An empty
start leaves the saved score available for a later visit. See
[Scores and trends](../practice.md#scores-and-trends).
