# Notation

## Notation layout

`lessonNotation()` in [model.js](../src/notation/model.js) validates the lesson
and selects its voice strategy. A *voice* groups notes and rests with shared
stems and beams. [rhythm.js](../src/notation/rhythm.js) writes each beat on its
rhythmic grid. Layout candidates share the lesson's note references. Each
candidate groups references and triplet hints by voice and beat before conversion.
After selection, [engraving-rules.js](../src/notation/engraving-rules.js)
resolves shared beams, rest visibility, hi-hat marks and triplet placement.
The renderer takes the resolved bar, including its index for marker coordinates.
Keep layout rules general. Per-song exceptions and extra layout settings require
an accepted requirement.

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

## Score rendering

The renderer attaches an accent above the staff note and ghost-note parentheses
to the relevant notehead in a chord. See [lesson dynamics](lessons.md#dynamics)
for the shorthand that marks a track's unmarked notes as quiet.

`NotationView` caches engraving and retains six rows of independent bar copies.
`resetSession()` clears feedback/displayed bars while retaining templates;
`clearBars()` clears displayed geometry. Lesson/viewport changes invalidate
engraving; instrument toggles refresh feedback. The Drum key loads when opened
and is reused until the lesson changes; closing/reopening retries a failed load.
Session history remains in memory even as older displayed rows are recycled.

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
