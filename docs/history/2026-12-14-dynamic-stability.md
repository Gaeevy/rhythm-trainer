# Dynamic Stability · 2026-12-14

Added Dynamic Stability to Score and the Live Mastery Meter in scoring
version 2. Stability uses finalized MIDI matches and compares consecutive
strokes of the same instrument and prescribed dynamic. The first pair can
cross a bar or loop boundary. The last session card retains the final
Stability scores, and detailed history stores the configuration and pair
aggregates.

Selected technical exercises in [Jazz Paradiddles](../jazz-paradiddles.md#stability-tracks)
opt in without changing their musical content or lesson revisions.

See [practice guidance](../practice.md#dynamic-stability) for use and
[scoring and history](../development.md#practice-analytics) for implementation.
