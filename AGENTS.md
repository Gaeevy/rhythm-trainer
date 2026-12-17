# Working instructions

At session start, list Markdown under `${CODEX_HOME:-$HOME/.codex}/context/`
recursively and read the files relevant to the task. Read `python.md` before
writing Python. Use the project's terms for lessons, tracks, bars, beats,
notes, hits and ticks. The user practices jazz with an MPS-850 in Chrome on macOS.

## Read for the task

| Task | Read |
| --- | --- |
| Lessons, swing and songs | [Lesson format](docs/lessons.md#add-a-lesson), [swing rules](docs/lessons.md#writing-swing-lessons), [song workflow](docs/songs.md#add-or-change-a-song) |
| Backing | [Backing tracks](docs/backing.md) |
| Engraving and score feedback | [Notation layout](docs/notation.md#notation-layout), [notehead timing feedback](docs/notation.md#notehead-timing-feedback) |
| Controls and input | [Controls](docs/practice.md#controls), [input and sound](docs/practice.md#input-and-sound) |
| Clock, matching and scoring | [Hit assessment](docs/development.md#hit-assessment), [practice analytics](docs/development.md#practice-analytics) |
| Toolchain, checks and release | [Setup](docs/development.md#setup), [checks](docs/development.md#checks), [packaging and release](docs/development.md#packaging-and-release) |
| Backend work | [Migration roadmap](docs/backend-migration.md#implementation-stages) |

## Project constraints

- Keep GitHub Pages static. Use small JavaScript ES modules, HTML/CSS and JSON.
  Follow the approved migration stage for FastAPI work.
- Build the score and controls from lesson tracks. Keep data, input, audio,
  assessment and rendering separate. Preserve version 1 lessons, saved settings
  and exact ticks. Migrate settings at the storage boundary. An importer or
  lesson editor requires an accepted need.
- Use the [MPS-850 config](config/drumkits/mps-850.json) as the sole MIDI mapping
  source. Preserve automatic connections and retry. MIDI Learn, input selectors
  and browser mapping overrides require an accepted need. Use
  [instruments.js](src/instruments.js) for labels and
  [music-time.js](src/music-time.js) for timing.
- Keep audio and assessment on the Web Audio clock and animation independent.
  Preserve exact hit timestamps and the
  [guide drum behavior and notices](assets/drums/README.md).
- Preserve relative runtime asset URLs and keep generated output out of commits.
  Review affected docs and report checks in the PR or handoff. Keep unrelated
  user files intact. Commit and release only with the user's authorization.

Put agreed multi-step plans in `docs/plans/` unless the user specifies a
different location. On completion, summarize decisions in a dated
[history entry](docs/history/README.md) and update the index.
