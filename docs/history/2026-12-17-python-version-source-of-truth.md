# Python version source of truth

Use `.python-version` as the only Python version pin. `.tool-versions` holds
Node.js, uv and Go Task pins. The toolchain check accepts a Python minor pin,
such as `3.14`, or a full patch pin, such as `3.14.11`, and checks that the
runtime matches it and `requires-python` supports the same minor version.
The Docker build and image CI check use the same Python pin.

This removes a duplicate Python pin that could reject a valid runtime when
`.python-version` named a minor version. The local uv installation still
needs to match the uv version in `.tool-versions` for `task setup` to pass its
toolchain check. Use mise or asdf to select that uv version for this
repository instead of installing it globally. mise reads `.tool-versions`
directly and can run commands through `mise exec` without shell activation.
The Taskfile keeps its normal commands. Shell activation makes plain `task`
commands use the project pins, while `mise exec -- task ...` works without it.

See [development setup](../development.md#setup) for current pin ownership and
commands.
