# Practice guide

[Run locally](../../README.md#run-locally) or open the
[live app](https://rhythm-trainer-production.up.railway.app/) in Chrome.

## Controls

Choose an exercise from its folder or open **Lesson → Songs → song** for a song
lesson. On wide screens, hover over a song to open its lessons. On narrow
screens, choose a song and use **← Songs** to go back. The previous and next
buttons stay within the current folder. Browsing
preserves playback. Selecting a lesson resets practice. A failed load leaves
the previous lesson available.
Reloading restores the last selected lesson.

Set **BPM** with the slider or adjust it by **−5** or **+5** (20–300 BPM).
Use **Start loop** or **Space**. A successful Start resets the
session. Stop freezes results and saves the latest scored session for the lesson.
Changes to lessons, BPM, accompaniment, count-in, timing,
keys or enabled tracks stop playback. Volume and mute changes preserve it.
Disabled tracks stay visible and dimmed and are removed from guide sound and
scoring. When all tracks are disabled, the selected accompaniment still plays.

Choose **Metronome** or **Backing track** under **Accompaniment**.
The browser remembers tempo and accompaniment per lesson. New lessons start
with Metronome. Mixer levels and mute settings apply across lessons. Count-in
uses the metronome mixer settings. The backing and guide drums start together
and may repeat at different lengths. If a clip fails to load, repair the named
file and retry, or switch to Metronome.

### Swing Generator

Open **Lesson → Swing → Swing Generator**. The ride and pedal hi-hat stay
fixed. Set **Snare hits** and **Kick hits** to 0–8 per bar. Both can land
together on a beat or its swung offbeat (`1 let`). **Change every** repeats
the pattern for 1, 2, 4 or 8 bars. Adjacent patterns differ whenever possible.
Start with 2 snare hits, no kick and 2 bars. Try 1 bar for sight-reading.

Start plays the preview. The sequence loops after 256 bars. Restart for a
fresh sequence. Changing a setting stops the session and loads a new preview.
The browser remembers your choices. Tempo and accompaniment apply across
combinations. Each combination has its own [progress](progress.md#practice-progress)
and session report. Select it to see its results.

### Free play

Check **Free play** beside **Lesson** and press **Start** or **Space**.
The metronome starts without a count-in or guide drums. For YouTube, mute
the metronome and switch tabs. The timer continues while the tab is hidden.
Press **Stop** to [log the time](progress.md#daily-practice-activity).
Changing BPM stops and saves the session. Uncheck **Free play** to return
to the lesson. Free play keeps its own BPM and shares the mixer settings.

## Input and sound

Connect the kit's **USB MIDI** port and allow Chrome's MIDI permission on
localhost or HTTPS. All inputs use the [MPS-850 mapping](../../config/drumkits/mps-850.json).
On MIDI channel 10, closed hi-hat uses note 42, open hi-hat uses note 46,
and the hi-hat pedal uses note 44.
Use **Enable / retry MIDI** after a connection or permission error. Keyboard
input stays available. **Keyboard setup** shows and remaps keys.
Interrupted audio stops playback. In lessons, hiding the tab or losing MIDI input also stops playback. Start again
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
of simultaneous hits. Matched MIDI hits can also contribute [Dynamics](#dynamics)
and [Stability](#dynamic-stability). Misses and extras lower the score.
Scores update after the bar closes.
**—** means a metric is unavailable or needs more results. Hover over the
**Score** trend arrow to see the change. [Scoring rules](../development/assessment.md#practice-analytics)
describe the calculation.

The score panel sits beside notation on desktop and below it on smaller
screens. Each pad shows **Timing** and, where applicable, **Dyn** and
**Stab** in an aligned row. Its velocity meter spans the row below.
Above **Score**, check the mastered BPM, total logged lesson time and session
timer. The timer excludes count-in. When you reopen a lesson with the same
Base velocity, **Score** shows the last saved result with its duration and BPM.
A new session replaces that result after it ends with a matched hit in a
completed, scored bar. Open **Session report** for details.

### Base velocity

Open **Lesson settings** at the bottom of the analytics panel to set a snare
MIDI target from 21 to 102. On wide screens, look to the right of the score.
The panel starts collapsed and appears only for lessons with snare notes.
Lessons with snare notes start at 60 unless the lesson or your saved choice
specifies another value. The browser remembers the choice per lesson.
Changing it stops playback and leaves audio volume unchanged. **Free**
removes the normal target and restores saved snare limits and contrast rules.

Under **Practice settings → Dynamics thresholds**, set three percentages of
Base velocity for all lessons. The defaults are ±10% for normal strokes,
60% maximum for ghosts and 140% minimum for accents. At 60, aim for ghosts
≤ 36, normal strokes 54–66 and accents ≥ 84. The tolerance and ghost maximum round
down. The accent minimum rounds up and stops at MIDI velocity 127. Keep
ghost and accent limits outside the normal range.

The snare meter spans 30 velocity units on each side of Base velocity.
A shaded band shows the normal range when the lesson
includes normal strokes. Ghost and accent markers appear only for targets
within the scale. Hits beyond either edge appear at that edge.

### Dynamics

Read an unmarked note as a normal stroke, an accent mark as an emphasized
stroke, and a notehead in parentheses as a ghost note. In Jazz Paradiddles
04, accent beats 1 and 3 above the ordinary snare strokes. In 16,
play the parenthesized snare notes softly under the tom accents.

In Free mode, **Dynamics** and each pad’s **Dyn** score measure how much accents stand
out against normal strokes on the same pad. If the pad has only accents
and ghosts, the ghost strokes serve as the reference. The score also checks
absolute targets for ghost notes and for pads that have only accents.
Aim for comfortable contrast. Both quiet and loud accent strokes can achieve
full contrast credit.

Each MIDI hit, including an extra, leaves a dot that fades over two seconds.
A new hit at the same position restarts the pulse, even at the edge.
With reduced motion, dots fade without the expanding ring. Green means
on target, coral means outside the target and white means no absolute
verdict. Hover over the meter for the last velocity and result.
Free snare and pads without a base use the full MIDI scale. The hi-hat
pedal flashes on closure. Keyboard hits contribute timing.

Under **Practice settings → Dynamics thresholds**, choose **Snare** to check
its Free mode limits. Fresh settings use an introductory snare ghost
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
contributes **20%** of **Score** in Basic Drills and **10%** elsewhere.
With both velocity scores available, Basic Drills uses 60% Timing, 20%
Dynamics and 20% Stability. The Mastery Meter uses the same Score.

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

See [Practice Progress and History](progress.md) for mastery, activity, synchronization and exports.
