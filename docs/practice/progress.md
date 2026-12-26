# Practice Progress and History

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

## Session report

After stopping, open **Session report** below the pad scores. Choose a scored
attempt for the current lesson revision. Each completed bar has equal weight.
The live Score gives recent bars more weight. A numeric **Base** in the
attempt list identifies a [snare velocity target](controls.md#base-velocity).
Mastered BPM remains shared across targets.

For simultaneous notes, choose a pair. **Bias** is the average offset of
the second instrument relative to the first. **Gap** ignores the sign.
If the pedal alternates between 30 ms early and 30 ms late, Bias is zero
and Gap is 30 ms. **SD** shows how much offsets vary. Check **Pairs**
(matched / expected) before interpreting the percentage within 20 ms.
The table groups subdivisions with their beat across bars. A missing hit
lowers the pair score and contributes no offset. Older sessions may have
Consistency without pair data.

In **Practice by tempo**, read down a BPM column to compare days or across
a row to compare tempos. Each cell opens the last attempt with the selected
metric that day at that BPM. The grid shows up to 30 practice dates with
the same revision, enabled tracks, input mode, Base velocity and scoring version.
Use the session selector for earlier attempts or different setups.

## Daily practice activity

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

[Free play](controls.md#free-play) logs the full time from Start to Stop,
including pauses, even without MIDI. It appears separately in the daily
breakdown and has no score or mastery.

In lessons, a completed assessed bar counts toward logged practice when it contains a
matched note or an extra hit on an enabled track. Count-in, incomplete
bars and unattended bars add no time. Partial-track practice counts, even
with low scores. An attempt that ends before its first participating bar
closes stays in history with zero logged time.

## Import, export and sync

In **Practice settings → Practice History**, export or import a JSON
backup. Import keeps existing sessions and skips matching IDs with
identical data. A conflicting ID rejects the import. Use export and
import to move history between origins or browsers. Export before closing
the tab if the app reports a storage failure.

In local static mode, the browser holds the history for that origin and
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
