# Working instructions

At session start, list Markdown under `${CODEX_HOME:-$HOME/.codex}/context/`
recursively and read the files relevant to the task. Read `python.md` before
writing Python. Use the project's terms for lessons, tracks, bars, beats,
notes, hits and ticks. The user practices jazz with an MPS-850 in Chrome on macOS.

## Read for the task

Start with the matching section only. Follow links as the task requires.
Use the [index](docs/README.md) for other tasks and active plans. Consult
[decision history](docs/history/README.md) only to revisit a choice or regression.

| Task | Entry point |
| --- | --- |
| Local lessons | [Reset or pull lessons](docs/development/setup.md#local-lessons) · [Test fixtures](docs/development/testing.md#lesson-fixtures) |
| Lesson API and CLI | [Manage lessons](docs/authoring/catalog.md) · [API](docs/authoring/catalog.md#api) |
| Lesson JSON, swing, song, backing | [Schema](docs/authoring/lessons.md#json-schema) · [Swing](docs/authoring/lessons.md#writing-swing-lessons) · [Song](docs/authoring/songs.md#choose-the-excerpt) · [Backing](docs/authoring/backing.md) |
| Controls, MIDI, audio | [Controls](docs/practice/controls.md#controls) · [Input and sound](docs/practice/controls.md#input-and-sound) |
| Engraving, noteheads | [Layout](docs/development/notation.md#notation-layout) · [Feedback](docs/development/notation.md#notehead-timing-feedback) |
| Timing, scores, velocity, mastery | [Matching](docs/development/assessment.md#hit-assessment) · [Scores](docs/development/assessment.md#practice-analytics) · [Velocity](docs/development/assessment.md#velocity-scoring) · [Meter](docs/development/assessment.md#mastery-meter) |
| Progress, JSON import/export | [Progress](docs/practice/progress.md#practice-progress) · [Transfer](docs/practice/progress.md#import-export-and-sync) |
| Analyze practice sessions, compare days, diagnose timing | [Read sessions](docs/operations/sessions-analysis.md#read-one-account-on-railway) · [Interpret timing](docs/operations/sessions-analysis.md#interpret-timing) |
| Session records, revisions, daily totals | [Format](docs/development/history-format.md#practice-history) · [Revisions](docs/development/history-format.md#lesson-revisions) · [Durations](docs/development/history-format.md#durations) |
| FastAPI, login, IndexedDB | [Service](docs/development/backend.md#service-and-storage) · [Auth](docs/development/backend.md#authentication) · [Sync](docs/development/backend.md#browser-sync) |
| SQLite, REST, imports | [Storage](docs/development/history-api.md#storage-and-api) · [Endpoints](docs/development/history-api.md#endpoints) · [Limits](docs/development/history-api.md#write-limits) |
| Local setup, checks, source files | [Setup](docs/development/setup.md#setup) · [Checks](docs/development/testing.md#checks) · [Code map](docs/development/testing.md#code-map) |
| CI, Railway, recovery | [CI](docs/development/testing.md#packaging-and-release) · [Release](docs/operations/railway.md#release-from-github) · [Snapshot](docs/operations/backups.md#back-up-the-volume-and-history) · [Restore](docs/operations/backups.md#roll-back-or-restore) |

## Production migrations

Before merging a SQLite migration that will autodeploy, or applying one
directly, use the [backup skill](.agents/skills/backup/SKILL.md) with the
owner's authorization. Confirm the snapshot passed verification before
proceeding. See the [backup policy](docs/operations/backups.md#back-up-the-volume-and-history).

## Project constraints

- Keep the shared local and Railway frontend in small JavaScript ES
  modules, HTML/CSS and JSON. Keep realtime practice in the browser and
  authentication and persistence in FastAPI.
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

## Documentation maintenance

- Place current guides by reader task in practice, authoring, development
  or operations. Make the task clear in the title or opening paragraph.
  Use 100–150 lines as a review cue. Keep a complete procedure together.
- When a guide grows, compact repeated or stale material first. Split it
  into independently useful topics when the detail is needed. Keep necessary
  examples, constraints and rationale; use Git for superseded details.
- Maintain [the documentation index](docs/README.md) and links to exact
  sections. Give each rule or explanation one authoritative location.
- For work that needs a plan, keep one active file per feature in `docs/plans/`.
  On completion, update current guides, remove the plan and repair links.
  Save only [durable decision evidence](docs/history/README.md#what-to-keep).
  Add a task link above only for recurring work without a clear entry point.
- Write back changes to behavior, commands, decisions and workflows during
  the same task. Correct contradictions and outdated instructions where
  discovered. Update AGENTS.md for recurring project rules. Flag edits
  and summarize affected files and reasons in the handoff.
