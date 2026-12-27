# Rhythm Trainer documentation

## Practice as a drummer

- [Connect the kit and start a loop](practice/controls.md). Adjust sound and read feedback on the score.
- [Practice sight-reading with Swing Generator](practice/controls.md#swing-generator).
- [Track progress](practice/progress.md). Check mastery and daily practice time.
  [Review a session](practice/progress.md#session-report) and compare tempos.
  [Move or recover practice history](practice/progress.md#import-export-and-sync) with a JSON export.
- [Follow Jazz Paradiddles](practice/jazz-paradiddles.md). Practice swing, accents and pedal coordination.

## Write lessons and arrangements

- [Add a lesson](authoring/lessons.md#add-a-lesson). Check the JSON format, timing and swing.
- [Manage FastAPI lessons](authoring/catalog.md) with the CLI or [API](authoring/catalog.md#api).
- [Arrange a song](authoring/songs.md). Choose an excerpt and break it into exercises.
- [Add backing](authoring/backing.md). Prepare a MIDI clip or generate a progression.

## Develop the app

- [Run locally](development/setup.md#setup) and [create a local account](development/setup.md#account-commands).
- [Reset local lessons or copy the production catalog](development/setup.md#local-lessons).
- [Find the code](development/testing.md#code-map) and [choose checks](development/testing.md#checks) for a change.
- **Browser** — [Score rendering](development/notation.md) and [hit assessment](development/assessment.md).
- **Server** — [FastAPI, authentication and sync](development/backend.md).
- **Data contracts** — [Practice session format](development/history-format.md) and [history API](development/history-api.md).

## Operate production

- [Configure Railway](operations/railway.md#configure-the-service) or [release from GitHub](operations/railway.md#release-from-github).
- [Analyze practice sessions from Railway](operations/sessions-analysis.md#read-one-account-on-railway).
- [Back up SQLite](operations/backups.md#back-up-the-volume-and-history),
  [roll back or restore](operations/backups.md#roll-back-or-restore) and
  [compare exports](operations/backups.md#check-export-parity).

## Active plans

- [Lesson catalog and practice settings](plans/lesson-catalog.md)

## Track project decisions

- **Decision history** — [Review evidence behind earlier choices](history/README.md) when reconsidering them.
- **Coding agents** — [Working instructions](../AGENTS.md) link to the sections needed for each task.

## Source files and credits

[Local examples](../test/fixtures/lessons/) · [Backing clips](../assets/backing/) · [MPS-850 mappings](../config/drumkits/mps-850.json) ·
[Instruments](../src/instruments.js) · [Musical constants](../src/music-time.js) ·
[Drum recordings](../assets/drums/README.md) · [VexFlow and fonts](../assets/vendor/vexflow/README.md)
