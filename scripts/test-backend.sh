#!/bin/sh
# Use a private build and database, even if a developer server is running.
set -eu
work=$(mktemp -d)
port=${TEST_PORT:-8765}
url="http://127.0.0.1:$port"
python -m scripts.dev --port "$port" --output "$work/site" --db-dir "$work" >"$work/server.log" 2>&1 &
server=$!
cleanup() {
    kill "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
    rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
for attempt in $(seq 1 50); do
    if ! kill -0 "$server" 2>/dev/null; then
        cat "$work/server.log" >&2
        exit 1
    fi
    if grep -q 'Uvicorn running' "$work/server.log" && curl -fsS "$url/healthz" >/dev/null; then
        node scripts/browser-smoke.mjs --site "$work/site" --backend-url "$url/" --backend-db-dir "$work" "$@"
        exit 0
    fi
    sleep 0.2
done
cat "$work/server.log" >&2
exit 1
