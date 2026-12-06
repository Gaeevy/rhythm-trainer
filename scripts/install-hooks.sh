#!/bin/sh
set -eu

cd "$(git rev-parse --show-toplevel)"
hook=$(git rev-parse --git-path hooks/pre-commit)

if [ -L "$hook" ] || { [ -e "$hook" ] && ! grep -Fxq "# Managed by Rhythm Trainer's scripts/install-hooks.sh." "$hook"; }; then
    printf 'An existing hook needs to be integrated first: %s\n' "$hook" >&2
    exit 1
fi

mkdir -p "$(dirname "$hook")"
install -m 755 .githooks/pre-commit "$hook"
printf 'Installed pre-commit hook in %s\n' "$hook"
