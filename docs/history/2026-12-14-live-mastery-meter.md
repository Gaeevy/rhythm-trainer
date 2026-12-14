# Live Mastery Meter

The Mastery Meter measures progress from finalized musical bars using the
existing live Score. Each bar contributes once, including when several bars
close between display updates. The meter keeps its achieved state for the
rest of the session and updates Lesson Progress and the lesson dropdown
immediately.

Sessions save the result under mastery policy version 2 at finalization.
Earlier records retain their original qualification rule. Both policies
contribute to Mastered BPM for the recorded lesson revision.

See [Practice Progress](../practice.md#practice-progress) for the controls and
[Practice history](../development.md#practice-history) for the record format.
