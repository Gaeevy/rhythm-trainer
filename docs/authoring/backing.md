# Add a backing track

Use piano or clean electric guitar, with picked bass where the part calls for it.
Use generated backing for a practice progression or a local MIDI clip for a
specific arrangement. Both follow the practice tempo at the original pitch.

## MIDI backing

1. Match the first bar, pickups and notes to the drum excerpt. Record the source
   and excerpt in [Song sources](#song-sources).
2. Export a Standard MIDI File in format 0 or 1, in 4/4 with ticks per quarter
   note. Keep the notes inside the 1–16-bar backing loop. Extend notes that
   depend on pedal sustain before export. Channel 10 is reserved for drums.
3. Save the lowercase, hyphenated `.mid` file in the [asset folder](catalog.md#backing-assets). Set `bars` to
   the full backing length, including trailing rests. The drum and backing
   can loop at different lengths.

```json
{"midi": "chop-suey.mid", "bars": 2}
```

Use Program Change on the same track and channel as the notes. General MIDI
programs below are the displayed numbers. Other programs use the piano voice.

| Instrument | Program |
| --- | ---: |
| Piano | 1 |
| Clean electric guitar | 28 |
| Picked bass | 35 (33–40 share this voice) |

Run `task test:js` and practice two repeats to check the loop boundary.

## Generated backing

For generated backing, every field below is optional. With an empty or absent
`backing` object, the exercise uses the default progression.

```json
{
  "key": "D minor",
  "progression": ["i7", "iv7", "V7", "i7"]
}
```

| Field | Value |
| --- | --- |
| `key` | Tonic A–G with optional `b` or `#`, followed by `major` or `minor`. Defaults to `E minor` for straight exercises without a progression, and `C minor` for generated piano. |
| `progression` | One entry per backing bar. Use a scale degree for the whole bar or a list of chord changes within that bar. |
| `bars` | Integer from 1 to 16. Defaults to the number of entries in `progression`, or 4 without a progression. If both fields are present, their lengths must agree. |

In a list of chord changes, each object contains `tick` and `degree`. Tick
positions are relative to the start of the bar, from 0 to 383. Start with
tick 0 and list each later tick once in ascending order. Tick 192 is beat
three. Use the performed tick for a swung change, as with drum notes.

```json
{
  "key": "G minor",
  "progression": [
    [{"tick": 0, "degree": "I5"}, {"tick": 192, "degree": "#VII5"}],
    [{"tick": 0, "degree": "II5"}, {"tick": 192, "degree": "IV5"}]
  ]
}
```

Use Roman numerals I–VII for roots, with an optional `b` or `#` before the
numeral to alter the scale degree. Roots follow the major or natural minor
scale in the selected key. Uppercase gives a major triad and lowercase gives
a minor triad. The suffix `7` adds a minor seventh and `maj7` adds a major
seventh. Use `ø7` for a half-diminished seventh, `°` for a diminished triad
or `5` for a power chord with root and perfect fifth. In C minor, `V7` is
G–B–D–F and `V5` is G–D.

Straight exercises without an explicit progression default to clean guitar and
picked bass. The four-bar progression is `i7 → VImaj7 → III → VII` in minor
(`Em7 → Cmaj7 → G → D` in the default key) and `vi7 → IVmaj7 → I → V` in
major. With a custom length, repeat or trim that progression to fit.

Swing exercises, version 1 lessons and exercises with an explicit progression
use generated piano. Its default progression is `iiø7 → V7 → i7 → i7` in minor and
`ii7 → V7 → Imaj7 → Imaj7` in major. With a custom length and no progression,
the generator cycles through those degrees and uses the tonic chord in the
final bar. Use generator settings in lessons without a prepared backing file.

## Playback

Start loads a MIDI clip from the original asset folder. A missing or invalid clip
leaves transport stopped and retryable. MIDI keeps its resolution, program and
pitch bends. MIDI and generated notes use the guide drums' Web Audio origin.

### Generated playback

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

## Song sources

The clips are practice arrangements based on these charts.

| Lesson | Backing phrase | Source |
| --- | --- | --- |
| Autumn Leaves | Four bars in C minor around the closing vocal phrase. The hi-hat pedal keeps beats 2 and 4 through the fills. Cm7 enters on the first kick at tick 352 of bar 2. B7 and A7 enter on the kicks before beat three in bars 3 and 4. | [Jazz changes transposed to C minor for practice](https://spytunes.com/autumn-leaves-chords/) |
| Californication | The verse levels share the four-bar Am – Fmaj7 guitar and bass MIDI. Verse 01 repeats beats 1 and 4 twice in one practice bar at 60 BPM. Verse 02 opens the hi-hat on beat 4, and Verse 03 alternates open and closed hi-hat using Songsterr bars 19–20. Short snare rolls throughout the song lessons use two thirty-second hits starting on the last sixteenth of the beat. The opening two bars of the pre-chorus and chorus use generated backing. Pre-chorus plays Am – Fmaj7. Chorus plays C – G and Dm – Am, changing on beat 3 of each bar. Verse 02, Verse 03, pre-chorus and chorus use 96 BPM. | Supplied verse guitar and bass tablature, [Songsterr drum tab](https://www.songsterr.com/a/wsa/red-hot-chili-peppers-californication-drum-tab-s439), [7DrumLessons drum transcription, p. 1](https://www.7drumcity.com/uploads/4/4/2/7/4427384/californication_v4.pdf#page=1), [Music Dept Rockschool chord chart, p. 1](https://themusicdept.com/wp-content/uploads/2016/08/Jam-RHCP-Californication.pdf#page=1) |
| Chop Suey! | Two bars at 80 BPM. Clean electric guitar and picked bass in Drop C. | Supplied guitar and bass tablature, [drum transcription](https://freemusicsheets.neocities.org/Drums_24/System%20of%20A%20Down/Chop%20Suey%21%20Drum%20Tab%20by%20System%20of%20a%20Down%20_%20Songsterr%20Tabs%20with%20Rhythm.pdf) |
| Come Undone (Placebo) | Bars 2–5 at 85 BPM. The clean guitar plays C5 – C5 – B♭5 – B♭5 in eighths under a G–F–C lead figure. Both parts use the chart's F–B♭–E♭–A♭–C–C tuning. The ride carries the eighth notes and sixteenth-note triplets, with snare on the backbeat. | Supplied guitar and drum tablature, [Placebo recording](https://www.youtube.com/watch?v=FO2zaYPLUgE) |
| Fascination Street | Electric guitar and picked bass for bars 9–12. Bass slides follow the supplied tab, with slide lengths set for practice. | Supplied guitar and bass tablature |
| Set Fire to the Rain (Adele), verse | All five verse levels share the four-bar backing from section B at 108 BPM. Piano plays Dm – F – C – Gm and the opening vocal melody, with the pickup in bar 4. Levels 1–4 loop one drum bar. Level 5 loops the full four-bar drum part. | Supplied drum screenshots, [DrumsTheWord drum lesson](https://www.drumstheword.com/pdf/Adele_SetFireToTheRain_MiniSong.pdf#page=1), [RSL vocal score, p. 14](https://cloud.rslawards.com/file/download/vocals-female-grade-five-sample.pdf#page=1) |
| Set Fire to the Rain (Adele), chorus | Eight bars at 108 BPM with a piano chord pulse and bass. The backing uses Dm, C, Gm and B♭, with C entering on the last eighth of bars 2 and 7. The drum exercises isolate the groove, snare double, snare triplet and cymbal changes before the eight-bar loop. The practice arrangement omits the extra heads beneath the snare where both hands are playing snare and hi-hat. | Supplied drum screenshot (bars 56–63), [Van Tuyl Music Foundation piano transcription (bars 59–66)](https://www.vantuylmusic.org/wp-content/uploads/2022/12/Set-Fire-to-the-Rain-Adele-Transcription-Piano.pdf#page=3) |
