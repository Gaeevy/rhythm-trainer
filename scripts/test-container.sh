#!/bin/sh
set -eu

# Keep synthetic files out of the working tree.
(
    context_test=$(mktemp -d)
    trap 'rm -rf "$context_test"' EXIT
    mkdir "$context_test/source"
    cp .dockerignore .tool-versions "$context_test/source/"
    cd "$context_test/source"
    mkdir -p .rhythm-trainer backend assets/backing test/fixtures/lessons
    touch backend/app.py test/fixtures/lessons/example.json
    touch .env backend/.env .rhythm-trainer/rhythm-trainer.sqlite3 \
      assets/rehearsal.sqlite3 assets/backing/rehearsal.sqlite3-wal
    docker build --file - --output "type=local,dest=$context_test/exported" . <<'DOCKER'
FROM scratch
COPY . /
DOCKER
    test -f "$context_test/exported/backend/app.py"
    test -f "$context_test/exported/.tool-versions"
    test ! -e "$context_test/exported/test"
    test ! -e "$context_test/exported/.env"
    test ! -e "$context_test/exported/backend/.env"
    test ! -e "$context_test/exported/.rhythm-trainer"
    test ! -e "$context_test/exported/assets/rehearsal.sqlite3"
    test ! -e "$context_test/exported/assets/backing/rehearsal.sqlite3-wal"
)

docker build --tag rhythm-trainer:rehearsal .
python_pin=$(cat .python-version)
docker run --rm --entrypoint /app/.venv/bin/python rhythm-trainer:rehearsal -c '
import importlib.util
import shutil
import sys
from pathlib import Path
assert ".".join(map(str, sys.version_info[:len(sys.argv[1].split("."))])) == sys.argv[1]
assert all(importlib.util.find_spec(name) is None for name in ("ruff", "pytest", "httpx"))
assert shutil.which("node") and not shutil.which("uv")
assert not any(Path("/app").rglob("*.sqlite3*"))
' "$python_pin"
artifact_test=$(mktemp -d)
container=$(docker create rhythm-trainer:rehearsal)
trap 'docker rm "$container" >/dev/null; rm -rf "$artifact_test"' EXIT
task build:backend OUTPUT="$artifact_test/native"
docker cp "$container:/app/_backend_site" "$artifact_test/image"
diff -qr "$artifact_test/native" "$artifact_test/image"

uv run --locked python -m scripts.container_smoke rhythm-trainer:rehearsal
