# Lesson and song refactoring

Song excerpts use the same lesson JSON as exercises. The catalog discovers
those files, and the notation model chooses voice layouts from the rhythm.
Tests name real songs to cover rhythms and backing files that previously
needed fixes.

## Work in priority order

1. [x] Centralize catalog lookup, folder order, neighboring lessons and JSON
   loading. Use one catalog in the picker, app and saved settings.
2. [x] Prepare notation notes once per lesson and group each voice's notes
   and hints by beat. Reuse the prepared notes across layout candidates.
3. [ ] Give prepared backing files an explicit loading boundary. Keep
   relative paths, format-specific decoding and Start recovery in place.

Keep existing JSON, IDs, order, performance ticks, notation layout and
saved settings. Verify each step before starting the next. Use the existing
whole-catalog and browser checks, with focused tests where they cover a new
boundary. Archive this plan after final verification.
