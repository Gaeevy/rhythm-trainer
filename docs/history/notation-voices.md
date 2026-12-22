# Why voice selection depends on the rhythm

**2026-11-05 to 2026-12-06.** Independent cymbal voices made the ride pulse
clear but added redundant rests to dense songs. Combining compatible voices
removed 35 rests in Fascination Street. Combining every voice would obscure
the quarter-note ride in swing exercises.

Jazz paradiddle 05 exposed the other failure mode. Splitting a complete
triplet across pads produced two brackets and three rests for one beat.
The fill looked like separate rhythms when the hand moved to a tom.

We chose a rhythm-based rule in JavaScript. It can inspect overlapping beat
grids, keep the ride pulse separate and join a single sticking phrase across
pads. Song-specific exceptions would leave the next similar lesson unsolved.
See the [layout rules](../development/notation.md#notation-layout).
