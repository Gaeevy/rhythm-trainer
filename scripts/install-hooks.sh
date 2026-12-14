#!/bin/sh
set -eu

root=$(git rev-parse --show-toplevel)
cd "$root"
hooks=$(git rev-parse --path-format=absolute --git-path hooks)

# Check both destinations before replacing either installed hook.
for name in pre-commit pre-push; do
    destination="$hooks/$name"
    [ "$destination" != "$root/.githooks/$name" ] || continue
    if [ -L "$destination" ] || { [ -e "$destination" ] && ! grep -Fxq "# Managed by Rhythm Trainer's scripts/install-hooks.sh." "$destination"; }; then
        printf 'An existing hook needs to be integrated first: %s\n' "$destination" >&2
        exit 1
    fi
done

mkdir -p "$hooks"
for name in pre-commit pre-push; do
    if [ "$hooks/$name" = "$root/.githooks/$name" ]; then
        printf 'Using tracked hook %s\n' "$hooks/$name"
    else
        install -m 755 ".githooks/$name" "$hooks/$name"
        printf 'Installed %s in %s\n' "$name" "$hooks"
    fi
done
