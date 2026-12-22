# Practice guide

[Run locally](../README.md#run-locally) or open the
[live app](https://gaeevy.github.io/rhythm-trainer/) in Chrome.

## Controls

Choose an exercise from its folder or open **Lesson → Songs → song** for a song
lesson. On wide screens, hover over a song to open its lessons. On narrow
screens, choose a song and use **← Songs** to go back. The previous and next
buttons stay within the current folder. Browsing
preserves playback. Selecting a lesson resets practice. A failed load leaves
the previous lesson available.
Reloading restores the last selected lesson.

Set **BPM** and use **Start loop** or **Space**. A successful Start resets the
session. Stop freezes results and saves the latest scored session for the lesson.
Changes to lessons, BPM, accompaniment, count-in, timing,
keys or enabled tracks stop playback. Volume and mute changes preserve it.
Disabled tracks stay visible and dimmed and are removed from guide sound and
scoring. When all tracks are disabled, the selected accompaniment still plays.

Choose **Metronome** or **Backing track** under **Accompaniment**. Count-in
uses the metronome mixer settings. The backing and guide drums start together
and may repeat at different lengths. If a clip fails to load, repair the named
file and retry, or switch to Metronome.

## Input and sound

Connect the kit's **USB MIDI** port and allow Chrome's MIDI permission on
localhost or HTTPS. All inputs use the [MPS-850 mapping](../config/drumkits/mps-850.json).
On MIDI channel 10, closed hi-hat uses note 42, open hi-hat uses note 46,
and the hi-hat pedal uses note 44.
Use **Enable / retry MIDI** after a connection or permission error. Keyboard
input stays available. **Keyboard setup** shows and remaps keys.
Tab hiding, interrupted audio or MIDI input loss stops playback. Start again
after reconnecting.

Hear your own hits through the drum module. Hear the guide drums and
accompaniment through the computer. Retry Start after fixing a guide drum
loading error.

## Score and feedback

Read **L** as left hand and **R** as right hand. For simultaneous notes, read
their cues from the top of the staff down. **Drum key** explains pad positions.
The score follows playback. Browse with the score arrows while stopped.
Use **Retry notation** if the score fails to load.

Early noteheads move left and late noteheads move right. Misses stay dimmed;
extras briefly appear as hollow heads. Hover for the timing error. Reduced
motion keeps the static feedback.

The jazz exercises assume Crash 1 is on the left and Crash 2 is on the right.
Check the pad names in **MIDI setup**. In an accented paradiddle-diddle, follow the written accents and keep
unmarked strokes at a comfortable, even level. The app scores pad and timing. For the Jazz fills Tom 1 and Tom 3 move,
see the [lesson 03 demonstration at 10:51](https://www.youtube.com/watch?v=PFtjy_PYPS8&t=651s).

## Scores and trends

**Score** combines pad timing and **Consistency**, which measures the spread
of simultaneous hits. When the app evaluates the velocity of matched MIDI
hits with a dynamics target, **Dynamics** contributes **20%** of the overall
score before the [Stability blend](#dynamic-stability). Misses and extras lower the score. Scores update after the bar closes.
**—** means a metric is unavailable or needs more results. Hover over the
**Score** trend arrow to see the change. [Scoring rules](development.md#practice-analytics)
describe the calculation.

The score panel sits beside notation on desktop and below it on smaller
screens. Each pad shows **Timing** and, where applicable, **Dyn** and
**Stab** in an aligned row. Its velocity meter spans the row below.
Open **Session totals** for hit counts and session time. The timer excludes
count-in. When you reopen a lesson, **Score** shows the last saved result,
and **Session totals** shows its duration and BPM. A new session replaces
that result after it ends with a matched hit in a completed, scored bar.

### Dynamics

Read an unmarked note as a normal stroke, an accent mark as an emphasized
stroke, and a notehead in parentheses as a ghost note. In Jazz Paradiddles
02.04, accent beats 1 and 3 above the ordinary snare strokes. In 04.03,
play the parenthesized snare notes softly under the ride.

**Dynamics** and each pad’s **Dyn** score measure how much accents stand
out against normal strokes on the same pad. If the pad has only accents
and ghosts, the ghost strokes serve as the reference. The score also checks
absolute targets for ghost notes and for pads that have only accents.
Aim for comfortable contrast. Both quiet and loud accent strokes can achieve
full contrast credit.

The pad meter holds the last MIDI velocity, including extra hits. A marker
appears for a prescribed ghost maximum or an accent-only minimum. An
individual hit flashes red if it misses an absolute target. Hover over the
meter to read the velocity and the result. A relative accent has no
per-hit velocity verdict. The hi-hat pedal shows closure activity as a dot.
Keyboard hits contribute timing.

Under **Practice settings → Dynamics thresholds**, choose **Snare** to check
its effective limits. Fresh settings use an introductory snare ghost
maximum of **65**, a ghost maximum of **45** for other pads and an
accent-only minimum of **75**. Existing saved limits stay in effect. To try
65 on an existing setup, select **Snare** and enter **65** as the ghost note
maximum. Set the accent minimum above it. **Use default thresholds** clears
the pad override, and editing **All pads (default)** sets the shared limits
for pads without overrides. Both limits are inclusive. Changes stop the loop
and apply on the next Start.

MIDI velocity depends on the drum module’s sensitivity, trigger thresholds
and velocity curves. The snare limit of 65 is an introductory target.
Use your ears and **MIDI setup** to check the response of your kit.

### Dynamic Stability

**Stability** measures how evenly you repeat strokes on the same instrument
at the same prescribed dynamic. Normal strokes, accents and ghost notes each
have their own rolling window. Both hands contribute to the same group.

In selected lessons, each group starts scoring after eight matched MIDI
strokes and uses up to 12 recent strokes. It responds to gradual drift as
well as alternating loud and soft strokes. Misses, extra hits, keyboard
hits and pedal closures supply no velocity to the calculation. Restarting
clears the windows.

Dynamics and Stability react to recent playing with a two-bar half-life.
**—** can mean that the lesson has no target for the metric, that it needs
more MIDI strokes, or that four bars have passed without a new evaluation.
Hover over the score label or pad score for its state. Available Stability
contributes **10%** of **Score**, including the Live Mastery Meter’s score.

## Timing and saved settings

In **Practice settings**, set count-in, on-time tolerance and latency offset.
A positive offset subtracts time from a hit. Localhost and the live site save
settings and last-session summaries separately.

For a real-kit check, compare marker and audio alignment, play simultaneous
hits over several loops, test reconnecting the kit and adjust latency. Check
the listening balance and score readability at your practice tempo. For
Stability, compare even strokes with deliberate left–right differences and
check quiet kick feathering on the MPS-850. Verify the velocity meters at
your playing distance, including pedal closures, soft strokes, accents and
clearing the display after a disconnect.

## Practice Progress

The BPM beside **Score** shows historical **Mastered BPM** and, when set,
**Target BPM**. The checkmark applies to the selected BPM. Hover over it
to see whether you mastered that BPM in a prior session or in this one.
The clock shows total logged time across saved sessions for this lesson.

The **lesson dropdown** marks mastered, practiced and unstarted lessons.
Folder counts include descendant lessons whose Mastered BPM reaches Target BPM.
Lessons without targets still get practice time and Mastered BPM.

The **Mastery Meter** fills from the bottom along the left edge of the
practice panel. Enable every lesson instrument that has notes to track
mastery. Each assessed bar with a matched hit and a live Score of at least
**85** adds its duration. A Score below 85 or a bar with expected notes and
zero matches subtracts three times the bar duration. Count-in and empty
musical bars leave progress unchanged.

At **120 seconds** the meter stays full and the checkmark appears for the
selected BPM. The lesson dropdown updates immediately. Playback continues
at the same BPM. The browser saves mastery when the session ends, including
on Stop or page exit. Each Start begins a fresh attempt.

**Mastered BPM** is the highest qualified tempo for that revision. Older
sessions still qualify with a whole-session score of at least 85, 120 seconds
of assessed bars, all scoreable tracks enabled and at least one matched note.

The header tracks **25 minutes of logged practice each day**. Click it to
open **Practice Activity** and see the last 90 days. Hover over a day or
use the arrow keys in the calendar to see its totals. Click or tap a day
to keep its lesson breakdown selected. A day uses the local date at the
time of practice.

Select **Download practice details** below a day with logged practice to save
its complete session records. For a session that spans midnight, the calendar
shows the duration logged on the selected date. The file keeps the full session
durations, scores and session ID. In the JSON, `durationByDate` gives the logged
duration in milliseconds for each date. Import daily files through **Practice
History**. A session present in several files is imported once.

A completed assessed bar counts toward logged practice when it contains a
matched note or an extra hit on an enabled track. Count-in, incomplete
bars and unattended bars add no time. Partial-track practice counts, even
with low scores. An attempt that ends before its first participating bar
closes stays in history with zero logged time.

In **Practice settings → Practice History**, export or import a JSON
backup. Import keeps existing sessions and skips matching IDs with
identical data. A conflicting ID rejects the import. Use export and
import to move history between origins or browsers. Export before closing
the tab if the app reports a storage failure.

On GitHub Pages, the browser holds the history for that origin and
**Clear history** removes it after confirmation. The FastAPI version
requires sign-in and syncs append-only history. With the app already open,
you can keep practicing during a connection loss once the lesson and its
audio have loaded. Sessions waiting to sync survive browser restarts and
are included in full and daily exports. Load the app with a connection
after restarting. Sign in again if the session expired. Imports need a
server connection.

**Sign out** hides account history. The same account can sync its pending
sessions after signing in again. Use **Export conflicts** to save any
local copy that differs from a saved server session. Preferences and the
last Score card stay in browser storage.
