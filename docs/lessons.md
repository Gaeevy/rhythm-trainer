# Lesson format

## Add a lesson

Add one JSON file under [lessons/](../lessons/), then refresh the local app.
See [Add or change a song](songs.md) for song excerpts. The existing exercise
folders group by feel, source or technique. `Straight: Exercises/` follows “Single
16th-Note Subdivisions on the Snare” in *The Breakbeat Bible*.

The lesson menu follows the folder hierarchy. Root files appear under Other.
Exercises follow filename order. For song lessons, set `title` to
`<section> <two-digit number> · <details>`, for example
`Chorus 02 · Snare double`. Song sections appear in the order of their first
lesson filename. Lessons within each section follow the number in the title.
Use unique, lowercase hyphenated filenames across all folders. The filename
without `.json` is the stable lesson ID. Moving a file preserves saved selection
and tempo. Renaming changes its ID.

Songs and exercises use the same schema. Save any [MIDI clip](#backing-track)
beside its lesson JSON. Run the [checks](development.md#checks) and try the lesson.

## JSON schema

Use version 2 for new lessons:

```json
{
  "version": 2,
  "title": "Swing ride and pedal chick",
  "bpm": 80,
  "targetBpm": 100,
  "time_signature": [4, 4],
  "bars": 1,
  "notation": {"feel": "swing"},
  "tracks": [
    {"instrument": "ride", "notes": [0, 96, 160, 192, 288, 352]},
    {"instrument": "hi_hat_pedal", "notes": [96, 288]}
  ]
}
```

The example includes the optional `targetBpm` field. Title is nonempty and BPM is finite and
positive (practice rounds/clamps to 20–300). Meter is `[4, 4]`. Version 2
lessons can span 1–32 bars.
Each track has a unique `instrument` and sorted, unique integer `notes` from 0
through `bars * 384 - 1`. At least one note is required across all tracks; empty
tracks and simultaneous notes on different instruments are allowed. Unknown
fields/instruments are rejected. The optional `backing` block is described below.

Supported instruments: `kick`, `snare`, `hi_hat_closed`, `hi_hat_open`,
`hi_hat_pedal`, `tom_1`–`tom_4`, `crash_1`, `crash_2`, `ride`. Labels live in
[instruments.js](../src/instruments.js); staff positions in
[drum-key.js](../src/notation/drum-key.js). MIDI mapping is independent of lesson data.
Version 1 uses the same base fields without `notation`, spans 1–16 bars and
displays literal rhythms.

Version 2 snare, tom and crash tracks can include a `sticking` string. Write one
`L` or `R` per note in track order, for example
`{"instrument": "snare", "notes": [0, 32, 64], "sticking": "LLR"}`.
Omit the field for a track without hand labels.

`targetBpm` is optional in lesson versions 1 and 2. Use an integer from
20 to 300 for the intended proficiency tempo. `bpm` remains the starting
tempo. Lessons without a target still record [Practice Progress](practice.md#practice-progress).

### Dynamics

Version 2 tracks can prescribe **accent** and **ghost** notes with a
`dynamics` object. List their performance ticks in `accents` and `ghosts`.
Each tick can appear in one list. An unmarked note is a **normal** stroke
with no absolute velocity target.

```json
{"instrument": "snare", "notes": [0, 64, 96, 160], "sticking": "RLRR",
 "dynamics": {"accents": [0], "ghosts": [160]}}
```

The score marks tick 0 with an accent and encloses the notehead at tick 160
in parentheses. Ticks 64 and 96 are normal strokes. This works with both
straight and swing notation. Existing tracks with `"unmarked": "ghost"`
continue to prescribe ghost notes on every non-accented tick of that track.
Their ghost notes also show parentheses. Use the explicit `ghosts` list
when authoring lessons. See [Dynamics in practice](practice.md#dynamics).

### Dynamic Stability

Set the optional top-level `"stabilityTracks": ["snare"]` in a version 1 or 2
lesson to score how evenly players repeat comparable MIDI strokes. Each
instrument must be present in the lesson and can appear once.
`hi_hat_pedal` is excluded. Omit the field or use an empty array to disable
Stability. Select tracks with a technical goal such as even rudiments or bass
drum feathering. Use the existing track dynamics to mark intentional
contrasts. See [Dynamic Stability in practice](practice.md#dynamic-stability).

## Backing track

Use the optional `backing` object for a [MIDI clip or generated progression](backing.md).

## Ticks and feel

One quarter-note beat is **96 ticks**; one bar is **384 ticks**. Notes store
performance positions across the entire lesson. Add 384 for each following bar.
Playback/assessment use these exact positions.

| Subdivision | Tick spacing |
| --- | ---: |
| Quarter | 96 |
| Straight eighth | 48 |
| Sixteenth | 24 |
| Thirty-second | 12 |
| Eighth-note triplet | 32 |
| Sixteenth-note triplet | 16 |

`notation` requires `feel` (`straight` or `swing`) and accepts optional `triplets`.
Straight uses literal positions. Swing writes beat offsets 0/64 as ordinary
0/48 eighths with a fixed 2:1 feel. **Store 64 for the swung offbeat.** Conversion
affects written notation only, so playback never applies swing twice. Explicit
triplets and finer binary subdivisions stay literal; sixteenth-note swing is
unsupported.

### Writing swing lessons

- Use `"feel": "swing"` for swung eighths. When hits fall only at beat offsets
  0 and 64 (beat and swung offbeat), omit eighth-note triplet hints.
- A hit at offset 32 makes compatible swung eighths on that beat display as
  explicit triplets across instruments. See [notation layout](notation.md#notation-layout).
- Use a [triplet hint](#explicit-triplets) when students need to see all three
  slots even if the middle slot is empty, or to mark a sixteenth-note triplet.

## Explicit triplets

A hint references an existing note with `instrument`, `tick` and optional `unit`
(8 or 16, default 8). It identifies a three-slot group, including any rests.
Duplicate/overlapping groups on an instrument, missing references, unsupported
fields/units and notes outside the group's slots are rejected.

```json
{
  "feel": "swing",
  "triplets": [{"instrument": "snare", "tick": 608}]
}
```

Unit 8 uses the containing quarter beat: slots 576/608/640. Another instrument
can fill a silent slot when it shares the triplet's grid. Unit 16 uses the containing half-beat:
`{"instrument":"ride","tick":144,"unit":16}` identifies slots 144/160/176.
Adjacent half-beat groups are allowed. See [Come Undone (Placebo)](../lessons/Songs/Come%20Undone%20%28Placebo%29/placebo-come-undone.json)
for sixteenth triplets with rests.

## Notation limits

The [layout rules](notation.md#notation-layout) define voices, durations and grid
fallbacks. If a valid rhythm cannot render, playback and scoring remain available.

General ties/dotted durations, arbitrary tuplets/meters, custom voices,
separately scored rims/bells/edges, variable swing, editing and printing are
outside the supported format.
