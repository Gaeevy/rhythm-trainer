# Rhythm Trainer

[**Open the trainer →**](https://rhythm-trainer-production.up.railway.app/) · [Static fallback](https://gaeevy.github.io/rhythm-trainer/) · [Documentation](docs/README.md)

[![Check backend](https://github.com/Gaeevy/rhythm-trainer/actions/workflows/backend.yml/badge.svg)](https://github.com/Gaeevy/rhythm-trainer/actions/workflows/backend.yml) [![Check and deploy Pages](https://github.com/Gaeevy/rhythm-trainer/actions/workflows/pages.yml/badge.svg)](https://github.com/Gaeevy/rhythm-trainer/actions/workflows/pages.yml)

A browser-based drum-practice app for the **Millenium MPS-850**, built for
**Chrome on macOS**. Play with MIDI or a keyboard, loop custom JSON lessons,
and read timing feedback on the score. Practice with recorded guide drums,
a metronome or a [backing track](docs/authoring/backing.md).

![Notation practice with timing feedback and the score sidebar](docs/images/notation.png)

The screenshot shows a demo with simulated input. The app runs in the browser.
FastAPI serves the production frontend and syncs practice history to SQLite.
The static fallback keeps history in browser storage.

## Run locally

Install the repository-pinned tools with mise or asdf. With mise, run
`mise install`, then:

```sh
mise exec -- task setup
mise exec -- task dev
```

Use `task dev:static` for the static development server. See
[development setup](docs/development/setup.md#setup) for toolchain details and checks.

Create a [local account](docs/development/setup.md#account-commands) for FastAPI mode.
Open [localhost:8000](http://localhost:8000) in Chrome. Choose a lesson and press
**Start loop** or **Space**. Connect the kit's USB MIDI port to use the pads.

## Documentation

[Practice](docs/README.md#practice-as-a-drummer) ·
[Write lessons](docs/README.md#write-lessons-and-arrangements) ·
[Develop](docs/README.md#develop-the-app) ·
[Operate production](docs/README.md#operate-production) ·
[Project decisions](docs/README.md#track-project-decisions)

[AGENTS.md](AGENTS.md) points agents to the relevant sections.
