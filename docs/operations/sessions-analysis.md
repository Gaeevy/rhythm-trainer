# Analyze practice sessions

## Read one account on Railway

From the repository root, use the saved Railway CLI login. Check `railway whoami`
and `railway status` for the expected account, project and service
(`rhythm-trainer`, production). Run `railway ssh -e production -s rhythm-trainer`,
then start `/app/.venv/bin/python -B`. Use a session ID from the drummer's
[own JSON export](../practice/progress.md#import-export-and-sync) to select
one account. An older [saved export](backups.md#back-up-the-volume-and-history)
works if the session still exists. Do not list other accounts or assume a
username. Run the example one statement at a time and stop if the ID has
no unique match.

```python
import json
import sqlite3
db = sqlite3.connect("file:/data/rhythm-trainer.sqlite3?mode=ro", uri=True)
account, = db.execute("SELECT user_id FROM practice_sessions WHERE session_id = ?",
                      (input("Session ID: "),)).fetchall()
day = input("Local date (YYYY-MM-DD): ")
rows = db.execute("SELECT payload_json FROM practice_sessions WHERE user_id = ? "
                  "ORDER BY ended_at_ms", account)
sessions = [s for (raw,) in rows if day in (s := json.loads(raw))["durationByDate"]]
db.close()
for s in sessions:
    print(s["lessonTitle"], s["bpm"], s["durationByDate"][day], s.get("sessionScores"))
```

Durations are in milliseconds. Scores and [pair offsets](../development/history-format.md#pair-offsets)
cover the whole session, even across midnight. Compare attempts with the
[same setup](../practice/progress.md#session-report). Exit Python and SSH when done.

## Interpret timing

- Sum the selected date's milliseconds. Separate Free play from scored time.
  Compare full-session scores at equal BPM first. State changes in tempo,
  track selection or latency offset. Check the [score definitions](../development/assessment.md#practice-analytics).
- For a pad relative to the grid, use `instruments[pad].timingErrorsMs`.
  For a position, use [timing detail](../development/history-format.md#timing-detail).
  Divide `sum` by `count` for bias in ms. Positive means late. Pool sums and
  counts across attempts before dividing. Skip empty samples. For example,
  `s["timingDetail"]["byTick"]["ride"]["96"]` isolates the ride on beat 2.
  Older sessions can lack timing detail or pair offsets.
- For two pads, use simultaneous pairs. Check their order, matched and
  expected counts, bias, absolute gap and share within ±20 ms. Separate beats
  2 and 4. A late ride relative to the pedal can also reflect an early pedal.
  Compare both with the grid. MIDI cannot identify which hand played a pad.
- Compare consecutive blocks within one attempt for changes in Timing,
  Consistency and missed notes. Check block length and how often the pattern
  repeats. A short last block or a different phrase can distort the comparison.
  Confirm a recurring pattern in another attempt before attributing a cause.
