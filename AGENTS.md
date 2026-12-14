# Working instructions

At session start, list Markdown under `${CODEX_HOME:-$HOME/.codex}/context/`
recursively and read the files relevant to the task. Read `python.md` before
writing Python. The user practices jazz on an MPS-850 in Chrome on macOS.
Use the project's terms for lessons, tracks, bars, beats, notes, hits and ticks.

## Read for the task

| Task | Read |
| --- | --- |
| Add or edit a lesson | [Lesson format](docs/lessons.md#add-a-lesson), [swing rules](docs/lessons.md#writing-swing-lessons) for swing |
| Add or change a song | [Song workflow](docs/songs.md#add-or-change-a-song) |
| Add or change backing | [Backing tracks](docs/backing.md) |
| Change engraving | [Notation layout](docs/notation.md#notation-layout) |
| Change score feedback | [Notehead timing feedback](docs/notation.md#notehead-timing-feedback) |
| Change practice controls or input | [Controls](docs/practice.md#controls), [Input and sound](docs/practice.md#input-and-sound) |
| Change clock, matching or scoring | [Hit assessment](docs/development.md#hit-assessment), [Practice analytics](docs/development.md#practice-analytics) |
| Set up, verify or release | [Setup](docs/development.md#setup), [Checks](docs/development.md#checks), [Packaging and release](docs/development.md#packaging-and-release) |
| Change Git hooks | [Git hooks](docs/development.md#git-hooks) |

## Project constraints

- Keep the app static for GitHub Pages. Use small JavaScript ES modules, HTML/CSS
  and JSON. Python tools may use the standard library. Adding a framework,
  backend, database, auth or external runtime service requires an accepted need.
- Build the score and controls from lesson tracks. Keep data, input, audio,
  assessment and rendering separate. Favor plain functions and small modules.
- Preserve version 1 lessons, saved settings and exact performance ticks. Migrate
  saved settings at the storage boundary. Add an importer or editor only with an
  accepted requirement.
- Use [the MPS-850 config](config/drumkits/mps-850.json) as the sole MIDI mapping
  source. Auto-connect all inputs and preserve permission/error retry. MIDI Learn,
  selectors and browser mapping overrides require an accepted requirement.
- Use [instruments.js](src/instruments.js) for labels and [music-time.js](src/music-time.js)
  for timing. Keep MIDI, audio and staff-position configuration separate.
- Keep audio scheduling and hit assessment on the Web Audio clock. Keep
  animation independent of both. Preserve exact input timestamps and note ticks.
- Preserve guide drum loading and retry, metronome sound, hi-hat choking,
  cancellation and asset notices. See [Guide drum assets](assets/drums/README.md).
- Preserve relative runtime asset URLs. Let the tooling generate the catalog and
  Pages output and keep them out of commits. Review affected docs before
  committing and report checks in the PR or handoff. Keep unrelated user files
  intact. Commit and release only with the user's authorization.

## Plans and history

Put agreed multi-step feature plans and their checks in `docs/plans/` while
active. On completion, summarize decisions in a dated [history entry](docs/history/README.md),
update the index and repair links. Keep current behavior in the relevant guide.
Use history for past decisions and Git or PRs for intermediate plans, reviews
and routine verification.
