# Lesson format

## Add a lesson

For FastAPI use the [catalog CLI](catalog.md). For `task dev:static`, add a
JSON file under [lessons/](../../lessons/) and refresh the page.
See [Add or change a song](songs.md) for song excerpts. The existing exercise
folders group by feel, source or technique. `Straight Exercises/` follows “Single
16th-Note Subdivisions on the Snare” in *The Breakbeat Bible*.

Use a lowercase hyphenated filename. Keep the file near related lessons.
Version 3 uses three fields to place a lesson in the menu.

- `id` is unique across the catalog. Use lowercase letters, digits and single
  hyphens between words. Reserve `free-play` and `swing-generator`. Keep the ID
  when moving or renaming a file to preserve selection, tempo and history.
- `group` names a folder or a path such as `Songs/Californication`. Groups
  sort alphabetically. Separate nonempty folder names with `/`.
- `order` is a positive integer unique within the group. For songs, number
  positions across all sections in the intended practice sequence.

Use sentence case and number exercise titles from 01, as in
`04 · Single paradiddle`. In Swing, `3&` means the swung offbeat after beat 3.
For songs use a section and its local number, as in `Chorus 02 · Snare double`.
The title is a display label. Changing it keeps the same menu position.

Save any [MIDI clip](#backing-track) beside its song or exercise JSON. Run the
[checks](../development/testing.md#checks) and try the lesson.

## JSON schema

Use version 3 for new lessons.

```json
{
  "version": 3,
  "id": "swing-pedal-study",
  "group": "Swing",
  "order": 16,
  "title": "16 · Ride and pedal chick",
  "practice": {"bpm": 80, "targetBpm": 100, "stabilityTracks": []},
  "timeSignature": [4, 4],
  "bars": 1,
  "notation": {"feel": "swing"},
  "tracks": [
    {"instrument": "ride", "notes": [0, 96, 160, 192, 288, 352]},
    {"instrument": "hi_hat_pedal", "notes": [96, 288]}
  ]
}
```

Supply a nonempty title, a `[4, 4]` meter and 1–32 bars.
The three practice fields shown above are required. Set `bpm` to the starting tempo.
Set `targetBpm` only when the lesson has a proficiency goal. Use `null` to
exclude it from folder targets while retaining [Mastered BPM](../practice/progress.md#practice-progress).
Both tempos use integers from 20 to 300. Choose [Stability tracks](#dynamic-stability)
independently of tempo targets.

Every lesson with snare notes offers [Base velocity](../practice/controls.md#base-velocity).
An omitted or null `practice.baseVelocity` defaults to 60. An integer
from 21 to 102 sets another initial target. A saved choice, including Free,
takes precedence. Including the field also selects the
[drill weights](../development/assessment.md#practice-analytics).

Each track has a unique `instrument` and sorted, unique integer `notes` from 0
through `bars * 384 - 1`. At least one note is required across all tracks; empty
tracks and simultaneous notes on different instruments are allowed. Unknown
fields/instruments are rejected. The optional `backing` block is described below.

Supported instruments: `kick`, `snare`, `hi_hat_closed`, `hi_hat_open`,
`hi_hat_pedal`, `tom_1`–`tom_4`, `crash_1`, `crash_2`, `ride`. Labels live in
[instruments.js](../../src/instruments.js); staff positions in
[drum-key.js](../../src/notation/drum-key.js). MIDI mapping is independent of lesson data.

Version 2 and 3 snare, tom and crash tracks can include one `L` or `R` per note in
`sticking`, for example `{"instrument": "snare", "notes": [0, 32, 64], "sticking": "LLR"}`.

### Legacy lessons

Versions 1 and 2 use the filename stem as ID, the parent folder as group,
`time_signature` for meter and top-level `bpm`, optional `targetBpm` and optional
`stabilityTracks`. They follow numbered v3 entries in mixed groups. Legacy-only
song groups retain section and title sorting. Version 1 uses literal rhythms
without `notation` and allows 1–16 bars. Version 2 allows 1–32 bars.

### Dynamics

Version 2 and 3 tracks can prescribe **accent** and **ghost** notes with a
`dynamics` object. List their performance ticks in `accents` and `ghosts`.
Each tick can appear in one list. An unmarked note is a **normal** stroke
with no absolute velocity target unless Base velocity is set.

```json
{"instrument": "snare", "notes": [0, 64, 96, 160], "sticking": "RLRR",
 "dynamics": {"accents": [0], "ghosts": [160]}}
```

The score marks tick 0 with an accent and encloses the notehead at tick 160
in parentheses. Ticks 64 and 96 are normal strokes. This works with both
straight and swing notation. Existing tracks with `"unmarked": "ghost"`
continue to prescribe ghost notes on every non-accented tick of that track.
Their ghost notes also show parentheses. Use the explicit `ghosts` list
when authoring lessons. See [Dynamics in practice](../practice/controls.md#dynamics).

### Dynamic Stability

Set `practice.stabilityTracks` to an array such as `["snare"]` to score how evenly players repeat comparable MIDI strokes. Each
instrument must be present in the lesson and can appear once.
`hi_hat_pedal` is excluded. Use an empty array to disable
Stability. Select tracks with a technical goal such as even rudiments or bass
drum feathering. Use the existing track dynamics to mark intentional
contrasts. See [Dynamic Stability in practice](../practice/controls.md#dynamic-stability).

## Backing track

Use the optional `backing` object for a [MIDI clip or generated progression](backing.md).

## Ticks and feel

One beat is **96 ticks**, one bar **384 ticks**. Add 384 per bar to get the exact
performance positions used for playback and assessment.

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
  explicit triplets across instruments. See [notation layout](../development/notation.md#notation-layout).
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
can fill a silent slot on the same grid. Unit 16 uses the containing half-beat:
`{"instrument":"ride","tick":144,"unit":16}` identifies slots 144/160/176.
Adjacent half-beat groups are allowed. See [Come Undone (Placebo)](../../lessons/Songs/Come%20Undone%20%28Placebo%29/placebo-come-undone.json)
for sixteenth triplets with rests.

## Notation limits

The [layout rules](../development/notation.md#notation-layout) define voices and grid fallbacks.
Valid rhythms that cannot render still support playback and scoring. General
ties/dotted durations, arbitrary tuplets/meters, custom voices, scored rims/bells/edges,
variable swing, editing and printing are unsupported.
