"""Serve locally or package the static site with a generated lesson catalog."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from typing import BinaryIO
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = "generated/lesson-catalog.js"


def assessment_revision(lesson: dict) -> str:
    """Fingerprint loop length, instruments, note ticks and effective dynamics."""
    tracks = []
    for track in lesson.get("tracks", []):
        dynamics = track.get("dynamics", {})
        accents = set(dynamics.get("accents", []))
        ghosts = set(dynamics.get("ghosts", []))
        notes = [
            (
                tick,
                "accent"
                if tick in accents
                else "ghost"
                if tick in ghosts
                else dynamics.get("unmarked"),
            )
            for tick in track["notes"]
        ]
        tracks.append((track["instrument"], notes))
    meter = (
        lesson.get("timeSignature") if lesson.get("version") == 3 else lesson.get("time_signature")
    )
    payload = json.dumps([lesson.get("bars"), meter, sorted(tracks)])
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:24]


def catalog_entry(lesson: dict, relative: Path) -> dict:
    title = lesson.get("title")
    if not isinstance(title, str) or not title.strip():
        raise ValueError(f"{relative}: title must be a nonempty string")
    entry = {"title": title, "path": relative.as_posix()}
    if lesson.get("version") == 3:
        lesson_id = lesson.get("id")
        group = lesson.get("group")
        order = lesson.get("order")
        if not isinstance(lesson_id, str) or not re.fullmatch(
            r"[a-z0-9]+(?:-[a-z0-9]+)*", lesson_id
        ):
            raise ValueError(f"{relative}: invalid lesson ID")
        if not isinstance(group, str) or any(
            part.strip() != part or part in ("", ".", "..") for part in group.split("/")
        ):
            raise ValueError(f"{relative}: invalid group")
        if type(order) is not int or not 1 <= order < 2**53:
            raise ValueError(f"{relative}: order must be a positive safe integer")
        entry["order"] = order
        practice = lesson.get("practice")
        if not isinstance(practice, dict) or set(practice) - {"baseVelocity"} != {
            "bpm",
            "targetBpm",
            "stabilityTracks",
        }:
            raise ValueError(f"{relative}: invalid practice fields")
        base = practice.get("baseVelocity")
        if base is not None and (type(base) is not int or not 21 <= base <= 102):
            raise ValueError(f"{relative}: invalid practice.baseVelocity")
        if type(practice["bpm"]) is not int or not 20 <= practice["bpm"] <= 300:
            raise ValueError(f"{relative}: invalid practice.bpm")
    else:
        lesson_id = relative.stem
        group = relative.parent.as_posix() if relative.parent != Path(".") else ""
        practice = lesson
    if lesson_id in ("free-play", "swing-generator"):
        raise ValueError(f"{relative}: reserved lesson ID {lesson_id}")
    entry.update(id=lesson_id, group=group)
    if "targetBpm" in practice and not (
        lesson.get("version") == 3 and practice["targetBpm"] is None
    ):
        target_bpm = practice["targetBpm"]
        if type(target_bpm) is not int or not 20 <= target_bpm <= 300:
            raise ValueError(f"{relative}: targetBpm must be an integer from 20 to 300")
        entry["targetBpm"] = target_bpm
    return entry


def catalog_entries(root: Path) -> list[dict]:
    """Read catalog metadata. Full lesson validation belongs to src/lesson.js."""
    lessons = []
    migration_path = root / "config/dynamics-v2-lesson-revisions.json"
    dynamics_migration = (
        json.loads(migration_path.read_text(encoding="utf-8")) if migration_path.exists() else {}
    )
    ids: dict[str, Path] = {}
    positions: dict[tuple[str, int], Path] = {}
    lesson_root = root / "lessons"
    if lesson_root.is_symlink() or any(path.is_symlink() for path in lesson_root.rglob("*")):
        raise ValueError("lessons/: use regular JSON files and folders, not symbolic links")
    for path in sorted(lesson_root.rglob("*.json")):
        relative = path.relative_to(lesson_root)
        if any(part.startswith(".") for part in relative.parts):
            continue
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", path.stem):
            raise ValueError(
                f"{relative}: use a regular JSON file with a lowercase hyphenated name"
            )
        try:
            lesson = json.loads(path.read_text(encoding="utf-8"))
        except (ValueError, OSError) as error:
            raise ValueError(f"{relative}: {error}") from error
        if not isinstance(lesson, dict):
            raise ValueError(f"{relative}: expected a lesson object")
        entry = catalog_entry(lesson, relative)
        lesson_id = entry["id"]
        if lesson_id in ids:
            raise ValueError(f"{relative}: duplicate lesson ID {lesson_id} in {ids[lesson_id]}")
        ids[lesson_id] = relative
        if "order" in entry:
            position = (entry["group"], entry["order"])
            if position in positions:
                raise ValueError(
                    f"{relative}: duplicate order {entry['order']} in {entry['group']} "
                    f"with {positions[position]}"
                )
            positions[position] = relative
        try:
            revision = assessment_revision(lesson)
        except (AttributeError, KeyError, TypeError, ValueError) as error:
            raise ValueError(f"{relative}: invalid tracks for lesson revision") from error
        entry["lessonRevision"] = revision
        migration = dynamics_migration.get(lesson_id)
        if migration and migration["to"] == revision:
            entry["previousDynamicsRevision"] = migration["from"]
        lessons.append(entry)
    if not lessons:
        raise ValueError("lessons/: at least one JSON lesson is required")
    if positions:
        lessons.sort(key=lambda item: (item["group"], item.get("order", 2**53)))
    return lessons


def catalog_source(root: Path) -> str:
    lessons = catalog_entries(root)
    return "export const BUNDLED_LESSONS = Object.freeze(" + json.dumps(lessons, indent=2) + ");\n"


def write_catalog(root: Path) -> None:
    source = catalog_source(root)
    target = root / CATALOG_PATH
    target.parent.mkdir(exist_ok=True)
    target.write_text(source, encoding="utf-8")


def build_site(root: Path, *, output: Path | None = None, backend: bool = False) -> Path:
    """Package runtime files, replacing only the default Pages output.

    Args:
        root: Repository root containing the runtime files.
        output: New directory for an isolated build. Defaults to `root/_site`.
        backend: Mark the HTML for backend mode. Requires an isolated output.

    Returns:
        Directory containing the built site.
    """
    if backend and (output is None or output.resolve() == (root / "_site").resolve()):
        raise ValueError("Backend builds require a separate --output directory")
    source = catalog_source(root)
    names = ("index.html", "style.css", "src", "lessons", "config", "assets")
    # Pages artifacts cannot contain links. Check before replacing an old build.
    for name in names:
        path = root / name
        if not path.exists():
            raise ValueError(f"Missing site asset: {name}")
        if path.is_symlink() or any(item.is_symlink() for item in path.rglob("*")):
            raise ValueError(f"Site assets must not contain symbolic links: {name}")
    html = (root / "index.html").read_text(encoding="utf-8")
    if "<head>" not in html or "<base " in html:
        raise ValueError("index.html must have a head and no existing base URL")
    if output is None:
        output = root / "_site"
        if output.is_symlink():
            raise ValueError("_site must not be a symbolic link")
        if output.exists():
            shutil.rmtree(output)
    elif any(output.resolve().is_relative_to((root / name).resolve()) for name in names):
        raise ValueError("Build output must be outside the runtime sources")
    output.mkdir()
    runtime = output / "runtime" / "staging"
    runtime.mkdir(parents=True)
    for name in names:
        if name == "index.html":
            continue
        path = root / name
        if path.is_dir():
            shutil.copytree(
                path, runtime / name, ignore=shutil.ignore_patterns(".*", "__pycache__", "*.pyc")
            )
        else:
            shutil.copyfile(path, runtime / name)
    (runtime / "generated").mkdir()
    (runtime / CATALOG_PATH).write_text(source, encoding="utf-8")
    # Version the complete runtime together: relative imports, recordings, config,
    # lessons and CSS cannot mix with assets cached from an older deployment.
    digest = hashlib.sha256(html.encode("utf-8"))
    for path in sorted(item for item in runtime.rglob("*") if item.is_file()):
        name = path.relative_to(runtime).as_posix().encode("utf-8")
        body = path.read_bytes()
        digest.update(len(name).to_bytes(8, "big") + name)
        digest.update(len(body).to_bytes(8, "big") + body)
    version = digest.hexdigest()[:16]
    runtime.rename(runtime.with_name(version))
    head = f'<head>\n  <base href="./runtime/{version}/">'
    if backend:
        head += '\n  <meta name="rhythm-trainer-mode" content="backend">'
        html = html.replace("<main>", "<main inert>")
    html = html.replace("<head>", head, 1)
    (output / "index.html").write_text(html, encoding="utf-8")
    (output / ".nojekyll").touch()
    return output


class SiteHandler(SimpleHTTPRequestHandler):
    """Generate the catalog on each request so adding a lesson needs a refresh."""

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_head(self) -> BinaryIO | None:
        if urlsplit(self.path).path != "/" + CATALOG_PATH:
            return super().send_head()
        try:
            body = catalog_source(Path(self.directory)).encode("utf-8")
        except (ValueError, OSError) as error:
            self.send_error(422, str(error))
            return None
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        return BytesIO(body)


class SiteServer(ThreadingHTTPServer):
    request_queue_size = 128


def create_server(root: Path, port: int = 8000, bind: str = "127.0.0.1") -> SiteServer:
    return SiteServer((bind, port), partial(SiteHandler, directory=str(root)))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "command", nargs="?", choices=("serve", "catalog", "build"), default="serve"
    )
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--output", type=Path, help="new directory for build output")
    parser.add_argument(
        "--backend", action="store_true", help="mark an isolated build for backend mode"
    )
    args = parser.parse_args()
    if args.output is not None and args.command != "build":
        parser.error("--output requires build")
    if args.backend and (args.command != "build" or args.output is None):
        parser.error("--backend requires build and --output")
    try:
        if args.command == "catalog":
            write_catalog(ROOT)
        elif args.command == "build":
            print(build_site(ROOT, output=args.output, backend=args.backend))
        else:
            catalog_source(ROOT)
            with create_server(ROOT, args.port) as server:
                print(f"Rhythm Trainer: http://127.0.0.1:{server.server_port}", flush=True)
                server.serve_forever()
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
