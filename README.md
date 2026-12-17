# Rhythm Trainer

[**Open the trainer →**](https://gaeevy.github.io/rhythm-trainer/) · [Documentation](docs/README.md)

[![Checks and deployment](https://github.com/Gaeevy/rhythm-trainer/actions/workflows/pages.yml/badge.svg)](https://github.com/Gaeevy/rhythm-trainer/actions/workflows/pages.yml)

A browser-based drum-practice app for the **Millenium MPS-850**, built for
**Chrome on macOS**. Play with MIDI or a keyboard, loop custom JSON lessons,
and read timing feedback on the score. Practice with recorded guide drums,
a metronome or a [backing track](docs/backing.md).

![Notation practice with timing feedback and the score sidebar](docs/images/notation.png)

The screenshot shows a demo with simulated input. The app runs in the browser.
Python serves it locally and packages it for GitHub Pages.

## Run locally

Install the repository-pinned tools with mise or asdf. With mise, run
`mise install`, then:

```sh
mise exec -- task setup
mise exec -- task dev
```

Use `task dev:static` for the static development server. See
[development setup](docs/development.md#setup) for toolchain details and checks.

Open [localhost:8000](http://localhost:8000) in Chrome. Choose a lesson and press
**Start loop** or **Space**. Connect the kit's USB MIDI port to use the pads.

## Documentation

See the [documentation index](docs/README.md) for the guides and asset credits.
[AGENTS.md](AGENTS.md) points agents to the relevant sections.
