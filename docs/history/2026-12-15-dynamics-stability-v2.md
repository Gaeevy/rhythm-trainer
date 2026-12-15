# Dynamics and Stability v2 · 2026-12-15

Practice exports showed that binary absolute targets assigned nearly the
same Dynamics score to snare contrasts of 14 and 36 velocity units.
Synthetic tests based on those contrasts now score about 55 and 100.
Stability uses local population standard deviation so gradual velocity
drift reduces the score. The implementation uses the existing assessment
results and lesson clock. See [scoring and history](../development.md#practice-analytics)
for the algorithms and [practice guidance](../practice.md#dynamics) for calibration.

## Curriculum review

Reviewed all 80 Jazz Paradiddles lessons. The 51 changes to prescribed
dynamics only changed ghost strokes to normal strokes. Six more lessons
now list existing ghost notes explicitly and retain their prior revision.
Those six lessons are 02.13, 02.15, 04.03, 04.04, 04.13 and 05.12.
A comparison against the previous lessons verified the IDs, note ticks,
rhythmic subdivisions, sticking, instrument assignments, loop lengths,
accent positions, starting BPM, target BPM and Stability opt-ins.

| Stage | Ghost strokes changed to normal | Ghosts retained |
| --- | --- | --- |
| 02 · Swing Paradiddles | 02.04–02.08, 02.10–02.12, 02.14 and 02.16 | 02.13 kick and 02.15 snare. The 02.14 kick also keeps its feathered target. |
| 03 · Six-note Rudiments | 03.04–03.08, 03.10 and 03.12–03.16 | The 03.16 kick remains feathered. |
| 04 · Jazz Ride and Comping | 04.05–04.07 and 04.14 | 04.03 and 04.04 snare and 04.13 kick. 04.08 and 04.13 retain their existing explicit snare ghosts. |
| 05 · Triplet Displacement | 05.02–05.11 and 05.14–05.16 | 05.12 snare. The 05.09 kick remains feathered. |
| 06 · Musical Application | 06.01–06.04, 06.07 and 06.09–06.16 | The 06.08 quiet texture, 06.12 quiet introduction and release, and 06.15 feathered kick retain their explicit ghosts. |

In 02.04, ordinary snare strokes are unmarked and beats 1 and 3 still
show accents. In 04.03, every snare note now has visible parentheses.
In 06.12, the middle of the solo uses normal strokes and accents, and
the introduction and release retain parenthesized snare notes.

## Compatibility

Scoring version 3 records each v2 algorithm’s evaluation counts and
quality sums. Earlier records keep their scores, pairwise Stability
statistics and durations. The revision migration carries mastered BPMs
forward only for the reviewed dynamics revisions. The Live Mastery Meter
continues to use 85 points, 120 seconds and a negative accumulation
multiplier of 3.

## Changed files

- Scoring and assessment use `src/analytics.js`, `src/assessment.js`,
  `src/dynamics.js`, `src/dynamic-analytics.js`, `src/score-quality.js`
  and `src/stability.js`.
- Practice, calibration and notation use `index.html`, `style.css`,
  `src/app.js`, `src/analytics-view.js`, `src/midi.js`,
  `src/pad-velocity-view.js`, `src/practice-settings.js`
  and `src/notation/model.js`.
- History and mastery use `src/session-history.js`, `src/session-summary.js`,
  `src/practice-progress.js`, `scripts/site.py` and
  [the revision map](../../config/dynamics-v2-lesson-revisions.json).
- Lesson JSON changes are listed by ID above. Guidance updates cover
  [Development](../development.md), [Practice](../practice.md),
  [Lessons](../lessons.md), [Notation](../notation.md) and
  [Jazz Paradiddles](../jazz-paradiddles.md) and the [history index](README.md).
- Tests cover scoring, calibration, curriculum, mastery and history in
  `test/dynamics.test.js`, `test/analytics.test.js`, `test/stability.test.js`,
  `test/jazz-paradiddles.test.js`, `test/practice-settings.test.js`,
  `test/practice-progress.test.js` and `test/test_site.py`.
  Browser scenarios are in `scripts/browser/analytics.mjs`,
  `scripts/browser/compact-panel.mjs` and `scripts/browser/progress.mjs`.
