# Rhythm Trainer

[**Open the trainer →**](https://rhythm-trainer-production.up.railway.app/) · [Documentation](docs/README.md)

[![CI](https://github.com/Gaeevy/rhythm-trainer/actions/workflows/ci.yml/badge.svg)](https://github.com/Gaeevy/rhythm-trainer/actions/workflows/ci.yml)

A browser-based drum-practice app for the **Millenium MPS-850**, built for
**Chrome on macOS**. Play with MIDI or a keyboard, loop custom JSON lessons,
and read timing feedback on the score. Practice with recorded guide drums,
a metronome or a [backing track](docs/authoring/backing.md).

![Notation practice with timing feedback and the score sidebar](docs/images/notation.png)

The screenshot shows a demo with simulated input. The app runs in the browser.
FastAPI serves the frontend and stores lessons and practice history in SQLite.

## Run locally

Install the repository-pinned tools with mise or asdf. With mise, run
`mise install`, then:

```sh
mise exec -- task setup
mise exec -- task dev
```

An empty local catalog starts with five examples. Use `task dev:pull-lessons`
to copy the production catalog or `task dev:reset` to restore the examples.
See [local lessons](docs/development/setup.md#local-lessons) for backup and account details.

Create a [local account](docs/development/setup.md#account-commands).
Open [localhost:8000](http://localhost:8000) in Chrome. Choose a lesson and press
**Start loop** or **Space**. Connect the kit's USB MIDI port to use the pads.

## Documentation

[Practice](docs/README.md#practice-as-a-drummer) ·
[Write lessons](docs/README.md#write-lessons-and-arrangements) ·
[Develop](docs/README.md#develop-the-app) ·
[Operate production](docs/README.md#operate-production) ·
[Project decisions](docs/README.md#track-project-decisions)

[AGENTS.md](AGENTS.md) points agents to the relevant sections.
