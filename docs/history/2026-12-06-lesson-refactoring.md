# Lesson and song refactoring

Songs and exercises share the lesson JSON schema. The catalog discovers those
files, and notation derives layouts from each lesson's rhythm and hints.
Song-specific JavaScript references cover regressions in the test suite.

## Completed in priority order

1. Centralized lesson lookup, folder order, navigation and JSON loading in
   the bundled catalog.
2. Prepared note references once per lesson and indexed the notes and triplet
   hints by voice and beat for each layout candidate.
3. Separated WAV and MIDI file loading from transport and retained paths
   relative to the lesson JSON.

The refactor preserved lesson files, IDs, order, performance ticks, notation
models and saved settings. Compared all 60 bundled lesson models, six browser
fixtures and 8,190 grid cases. Node and Python checks passed, and the full
Chrome suite passed at both Pages mounts. A delayed same-lesson reload verified the browser
test's wait before measuring score geometry.
