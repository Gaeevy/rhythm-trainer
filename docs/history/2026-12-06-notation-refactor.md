# Notation refactor

Fast-forwarded local `main` to `4b16e77` and completed the refactor for local review.

- [x] Separated rhythm conversion from engraving rules and kept voice strategy selection in `lessonNotation()`.
- [x] Passed resolved bar data to the renderer. Reused timing constants, staff positions and SVG setup.
- [x] Compared notation models against the base commit for all 60 bundled lessons and 8,190 onset combinations. Compared engraved SVG, marker anchors and staff positions for 136 bars in Chrome.
- [x] Ran the unit, Python and browser suites. Rechecked notation and score following on the final build at both Pages mounts. Updated the [notation layout guide](../notation.md#notation-layout).

Kept the rules in JavaScript because they depend on beat grids and overlap
between voices. The static site needs no additional parser or build step.
