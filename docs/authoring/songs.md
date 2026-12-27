# Add or change a song

## Choose the excerpt

Identify the recording or arrangement, section, tempo, and first and last bars.
A link to the exact drum tab plus bar numbers or recording timestamps is
usually enough. A screenshot also works. Include the whole line of notation so
the bar numbers, barlines, subdivisions, repeats and fills are visible. Include
the preceding or following bar if it contains a pickup or a transition. If the
staff positions are ambiguous, include the drum key or instrument labels.

Use the supplied version for the drum part. Cross-check unclear rhythms,
technique and section boundaries against the recording or another chart. Match
different charts by the audible phrase because editions can number bars
differently. When a symbol could change the played pattern, resolve it from
the source or document the practice arrangement. Two written sixteenths can
be two hits. A double-stroke roll also specifies how the strokes are played.

## Plan the practice steps

Use the **fewest useful steps** per section, including the final combined loop.
Three to five are usually enough for a section with several distinct skills.
Use fewer when the section needs less practice. Skip a separate basic groove
when the player already has the coordination and the next step introduces
the first real challenge. Skip a section that repeats material already
covered and offers no distinct practice loop.

1. List what changes in the section. Think about the pulse, snare placement,
   distinct fills, cymbal changes and transitions.
2. Start with the shortest loop that teaches the first useful skill. Order the
   remaining exercises from simpler to harder and give each one distinct
   focus. This is the **MECE** check. Cover every
   important challenge and give each challenge one dedicated exercise. Reuse
   the groove where it helps the player keep time. Merge variations that
   teach the same motion and subdivision.
3. Use one bar for an isolated fill when it loops naturally. Include a second
   bar when the exercise depends on the next downbeat. End with the complete
   selected excerpt, with the original order of fills and transitions.

For example, the Adele chorus uses a basic groove, two sixteenths on the
snare, a snare triplet, an open hi-hat into a crash, and the eight-bar loop.
The two snare exercises teach different subdivisions. The full loop puts
them back in context.

## Write the lessons

- Set `group` to `Songs/<song title>` for all sections of one song. Use the
  shared [lesson schema and naming rules](lessons.md#add-a-lesson). When
  editing an existing song, keep its lesson IDs so saved selection and tempo
  still resolve.
- Check the kit part against the drum key, especially simultaneous notes.
  If a source layers sounds that require a third hand, decide which hits the
  player will perform and document the reduction. Preserve the target
  rhythm and subdivision when adapting the part.
- Use the source's sticking when it is marked. Add `L` and `R` when hand
  choice matters for a double stroke, a triplet, a move across the kit, or
  the return to the groove. Check which hand is already on the cymbal. For
  example, if the right hand plays hi-hat with the first snare of a triplet,
  `L R L` lets the right hand return to hi-hat on the next downbeat. Enter
  one label per note on the annotated track. See the [schema](lessons.md#json-schema).

## Choose and verify the backing

Use [generated backing](backing.md#generated-backing) when a chord progression
is enough for practice. Use [local MIDI](backing.md#midi-backing) for a
specific voicing, rhythm, bass line or melody. Verify the sounding
key, including capo settings or transposed editions, and match the pickup
and first downbeat. Reuse a clip across steps when it fits their loops.
Record the excerpt, source and any arrangement choices in
[Song sources](backing.md#song-sources).

Run the [lesson checks](../development/testing.md#checks). Open the exercises in order.
Check the score and hand labels, then play two repeats of the full excerpt.
Check the seam with backing and confirm that the fill leads into the next
first beat.

## Sources by part

- **Drums.** A direct Songsterr link identifies the selected tab. Send its
  bar range and a screenshot if the drum key or subdivision is unclear. A
  drum lesson with notation and a demonstration can clarify doubles, rolls
  and hand choices. [Songsterr drum tab for Adele](https://www.songsterr.com/a/wsa/set-fire-to-the-rain-adele-drum-tab-s245444), [DrumsTheWord lesson and PDF](https://www.drumstheword.com/set-fire-to-the-rain-adele-ash-soan-free-video-drum-lesson-pdf-notation-learn-how-play-song-drums/)
- **Chords and vocal melody.** Look for a piano/vocal score or a lead sheet
  in the recording's key. If the preview ends before the target section,
  share the page that shows its vocal staff and chord symbols.
  [Musicnotes piano/vocal score](https://www.musicnotes.com/sheetmusic/adele/set-fire-to-the-rain/MN0091224), [RSL vocal-score sample](https://cloud.rslawards.com/file/download/vocals-female-grade-five-sample.pdf#page=1)
- **Instrumental backing.** A piano transcription helps locate the chord
  changes and bass notes. For a guitar-led arrangement, a guitar and bass
  tab for the same recording gives the voicings and rhythms.
  [Van Tuyl Music Foundation’s Adele piano transcription](https://www.vantuylmusic.org/wp-content/uploads/2022/12/Set-Fire-to-the-Rain-Adele-Transcription-Piano.pdf#page=3)
