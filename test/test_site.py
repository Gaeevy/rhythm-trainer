"""Checks for lesson discovery, live refresh, and the Pages artifact."""

from __future__ import annotations

import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path

from scripts.site import (
    CATALOG_PATH,
    assessment_revision,
    build_site,
    catalog_source,
    create_server,
)


class SiteTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        (self.root / "lessons").mkdir()
        self.add_lesson("swing-02", "Second")
        self.add_lesson("swing-01", 'First "lesson"')

    def add_lesson(self, name: str, title: str) -> None:
        path = self.root / "lessons" / f"{name}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"title": title}))

    def test_discovery_uses_filename_order_and_json_titles(self) -> None:
        source = catalog_source(self.root)
        catalog = json.loads(source.split("Object.freeze(")[1].removesuffix(");\n"))
        self.assertTrue(all(entry.pop("lessonRevision") for entry in catalog))
        self.assertEqual(
            catalog,
            [
                {"id": "swing-01", "title": 'First "lesson"', "path": "swing-01.json", "group": ""},
                {"id": "swing-02", "title": "Second", "path": "swing-02.json", "group": ""},
            ],
        )

    def test_folders_group_lessons_and_moves_preserve_ids(self) -> None:
        self.add_lesson("Swing [YouTube]/swing-03", "Third")
        (self.root / "lessons/Songs").mkdir()
        (self.root / "lessons/swing-01.json").rename(self.root / "lessons/Songs/swing-01.json")
        catalog = json.loads(
            catalog_source(self.root).split("Object.freeze(")[1].removesuffix(");\n")
        )
        moved = next(entry for entry in catalog if entry["id"] == "swing-01")
        self.assertEqual(moved["group"], "Songs")
        self.assertEqual(moved["path"], "Songs/swing-01.json")
        self.assertEqual(catalog[1]["group"], "Swing [YouTube]")
        self.add_lesson("Swing/swing-03", "Duplicate")
        with self.assertRaisesRegex(ValueError, "duplicate lesson ID swing-03"):
            catalog_source(self.root)

    def test_v3_catalog_uses_explicit_identity_group_and_order(self) -> None:
        lesson = {
            "version": 3,
            "id": "keep-this-id",
            "group": "Songs/Study",
            "order": 2,
            "title": "A",
            "practice": {"bpm": 65, "targetBpm": None, "stabilityTracks": ["snare"]},
            "timeSignature": [4, 4],
            "notation": {"feel": "straight"},
            "bars": 1,
            "tracks": [{"instrument": "snare", "notes": [0, 96]}],
        }
        first = {**lesson, "id": "intro", "order": 1, "title": "Z"}
        first["practice"] = {**lesson["practice"], "targetBpm": 95}
        path = self.root / "lessons/swing-01.json"
        path.write_text(json.dumps(lesson))
        (self.root / "lessons/swing-02.json").write_text(json.dumps(first))
        catalog = json.loads(
            catalog_source(self.root).split("Object.freeze(")[1].removesuffix(");\n")
        )
        self.assertEqual([entry["id"] for entry in catalog], ["intro", "keep-this-id"])
        self.assertEqual(catalog[0]["targetBpm"], 95)
        self.assertNotIn("targetBpm", catalog[1])
        self.assertEqual(catalog[1]["group"], "Songs/Study")
        self.assertEqual(catalog[1]["path"], "swing-01.json")
        legacy = {"version": 2, "time_signature": [4, 4], "bars": 1, "tracks": lesson["tracks"]}
        self.assertEqual(catalog[1]["lessonRevision"], assessment_revision(legacy))
        for field, value in [
            ("id", "intro"),
            ("id", "free-play"),
            ("group", "Songs//Study"),
            ("order", 1),
            ("order", True),
            ("practice", {}),
            ("practice", {**lesson["practice"], "baseVelocity": 103}),
        ]:
            with self.subTest(field=field, value=value):
                path.write_text(json.dumps({**lesson, field: value}))
                with self.assertRaisesRegex(ValueError, "swing-01.json"):
                    catalog_source(self.root)

    def test_invalid_catalog_has_filename_in_error(self) -> None:
        path = self.root / "lessons/swing-01.json"
        for content in ("{", "null", '{"title": " "}', '{"title": 12}'):
            with self.subTest(content=content):
                path.write_text(content)
                with self.assertRaisesRegex(ValueError, "swing-01.json"):
                    catalog_source(self.root)

    def test_revision_tracks_assessable_content_and_catalog_carries_target_bpm(self) -> None:
        lesson = {
            "title": "Original",
            "bpm": 65,
            "targetBpm": 100,
            "bars": 1,
            "time_signature": [4, 4],
            "tracks": [
                {"instrument": "snare", "notes": [0, 96], "dynamics": {"unmarked": "ghost"}},
                {"instrument": "kick", "notes": [0]},
            ],
        }
        original = assessment_revision(lesson)
        self.assertEqual(
            original,
            assessment_revision(
                {
                    **lesson,
                    "title": "Renamed",
                    "bpm": 75,
                    "targetBpm": 110,
                    "tracks": list(reversed(lesson["tracks"])),
                }
            ),
        )
        self.assertEqual(
            original,
            assessment_revision(
                {
                    **lesson,
                    "tracks": [
                        {**lesson["tracks"][0], "dynamics": {"ghosts": [96, 0]}},
                        lesson["tracks"][1],
                    ],
                }
            ),
        )
        self.assertNotEqual(
            original,
            assessment_revision(
                {
                    **lesson,
                    "tracks": [
                        {**lesson["tracks"][0], "notes": [0, 48]},
                        lesson["tracks"][1],
                    ],
                }
            ),
        )
        self.assertNotEqual(original, assessment_revision({**lesson, "bars": 2}))
        self.assertEqual(
            original, assessment_revision({**lesson, "stabilityTracks": ["snare", "kick"]})
        )
        path = self.root / "lessons/swing-01.json"
        path.write_text(json.dumps(lesson))
        catalog = json.loads(
            catalog_source(self.root).split("Object.freeze(")[1].removesuffix(");\n")
        )
        self.assertEqual(catalog[0]["lessonRevision"], original)
        self.assertEqual(catalog[0]["targetBpm"], 100)
        path.write_text(json.dumps({**lesson, "targetBpm": True}))
        with self.assertRaisesRegex(ValueError, "targetBpm"):
            catalog_source(self.root)

    def test_dynamics_migration_applies_only_to_the_reviewed_destination_revision(self) -> None:
        lesson = {
            "title": "Swing",
            "bars": 1,
            "time_signature": [4, 4],
            "tracks": [
                {"instrument": "snare", "notes": [0, 64], "dynamics": {"accents": [0]}},
            ],
        }
        path = self.root / "lessons/swing-01.json"
        path.write_text(json.dumps(lesson))
        migration = self.root / "config/dynamics-v2-lesson-revisions.json"
        migration.parent.mkdir()
        original = assessment_revision(
            {
                **lesson,
                "tracks": [
                    {**lesson["tracks"][0], "dynamics": {"accents": [0], "unmarked": "ghost"}},
                ],
            }
        )
        migration.write_text(
            json.dumps({"swing-01": {"from": original, "to": assessment_revision(lesson)}})
        )

        def swing_entry() -> dict:
            return json.loads(
                catalog_source(self.root).split("Object.freeze(")[1].removesuffix(");\n")
            )[0]

        self.assertEqual(swing_entry()["previousDynamicsRevision"], original)
        path.write_text(json.dumps({**lesson, "bars": 2}))
        self.assertNotIn("previousDynamicsRevision", swing_entry())

    def test_invalid_filename_empty_directory_and_symlinks_fail(self) -> None:
        self.add_lesson("Unsafe Name", "Unsafe")
        with self.assertRaisesRegex(ValueError, "lowercase"):
            catalog_source(self.root)
        for path in (self.root / "lessons").iterdir():
            path.unlink()
        with self.assertRaisesRegex(ValueError, "at least one"):
            catalog_source(self.root)
        target = self.root / "outside.json"
        target.write_text('{"title": "Outside"}')
        (self.root / "lessons/link.json").symlink_to(target)
        with self.assertRaisesRegex(ValueError, "regular JSON"):
            catalog_source(self.root)
        (self.root / "lessons/link.json").unlink()
        (self.root / "lessons/linked-folder").symlink_to(self.root)
        with self.assertRaisesRegex(ValueError, "symbolic links"):
            catalog_source(self.root)

    def test_server_discovers_additions_and_deletions_without_restart(self) -> None:
        server = create_server(self.root, port=0)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            connection = http.client.HTTPConnection("127.0.0.1", server.server_port)
            self.addCleanup(connection.close)

            def request(method: str = "GET") -> tuple[int, bytes]:
                connection.request(method, "/" + CATALOG_PATH)
                response = connection.getresponse()
                self.assertEqual(response.getheader("Cache-Control"), "no-store")
                return response.status, response.read()

            self.assertEqual(request()[0], 200)
            self.add_lesson("Swing/new-lesson", "New lesson")
            self.assertIn(b'"id": "new-lesson"', request()[1])
            (self.root / "lessons/Swing/new-lesson.json").unlink()
            self.assertNotIn(b'"id": "new-lesson"', request()[1])
            self.assertEqual(request("HEAD"), (200, b""))
            (self.root / "lessons/swing-01.json").write_text("broken")
            self.assertEqual(request()[0], 422)
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_build_copies_only_runtime_files_and_replaces_old_output(self) -> None:
        for name in ("src", "config", "assets"):
            (self.root / name).mkdir()
            (self.root / name / "asset.js").write_text("test")
            (self.root / name / ".secret").write_text("private")
        for name in ("index.html", "style.css", "AGENTS.md", "private.txt"):
            (self.root / name).write_text("test")
        (self.root / "index.html").write_text(
            "<!doctype html><html><head></head><body></body></html>"
        )
        self.add_lesson("Swing [YouTube]/nested-lesson", "Nested")
        output = build_site(self.root)
        runtime = next((output / "runtime").iterdir())
        self.assertEqual((runtime / CATALOG_PATH).read_text(), catalog_source(self.root))
        self.assertTrue((runtime / "assets/asset.js").exists())
        self.assertTrue((runtime / "lessons/Swing [YouTube]/nested-lesson.json").exists())
        self.assertFalse((runtime / "assets/.secret").exists())
        self.assertFalse((output / "AGENTS.md").exists())
        self.assertFalse((output / "private.txt").exists())
        self.assertRegex(runtime.name, r"^[a-f0-9]{16}$")
        self.assertIn(
            f'<base href="./runtime/{runtime.name}/">', (output / "index.html").read_text()
        )
        (output / "stale.txt").touch()
        isolated = self.root / "isolated"
        self.assertEqual(build_site(self.root, output=isolated), isolated)
        self.assertEqual(
            (isolated / "index.html").read_bytes(), (output / "index.html").read_bytes()
        )
        backend = build_site(self.root, output=self.root / "backend", backend=True)
        marker = '<meta name="rhythm-trainer-mode" content="backend">'
        self.assertIn(marker, (backend / "index.html").read_text())
        self.assertNotIn(marker, (output / "index.html").read_text())
        self.assertFalse((output / "offline-worker.js").exists())
        self.assertFalse((backend / "offline-worker.js").exists())
        self.assertTrue((backend / "runtime" / runtime.name / CATALOG_PATH).is_file())
        with self.assertRaisesRegex(ValueError, "separate --output"):
            build_site(self.root, backend=True)
        with self.assertRaisesRegex(ValueError, "separate --output"):
            build_site(self.root, output=output, backend=True)
        self.assertTrue((output / "stale.txt").exists())
        with self.assertRaises(FileExistsError):
            build_site(self.root, output=output)
        with self.assertRaisesRegex(ValueError, "outside the runtime sources"):
            build_site(self.root, output=self.root / "assets/site")
        build_site(self.root)
        self.assertFalse((output / "stale.txt").exists())
        (self.root / "assets/link").symlink_to(self.root / "private.txt")
        with self.assertRaisesRegex(ValueError, "symbolic links"):
            build_site(self.root)
        self.assertTrue((output / "index.html").exists())

    def test_release_paths_are_deterministic_and_change_with_every_runtime_input(self) -> None:
        for name in ("src", "config", "assets"):
            (self.root / name).mkdir()
            (self.root / name / "asset.js").write_text("original")
        (self.root / "index.html").write_text("<html><head></head></html>")
        (self.root / "style.css").write_text("original")

        def release() -> str:
            output = build_site(self.root)
            return next((output / "runtime").iterdir()).name

        previous = release()
        self.assertEqual(release(), previous)
        for name in (
            "style.css",
            "src/asset.js",
            "assets/asset.js",
            "config/asset.js",
            "lessons/swing-01.json",
            "index.html",
        ):
            path = self.root / name
            path.write_text(path.read_text() + "\n")
            current = release()
            self.assertNotEqual(current, previous, name)
            previous = current
        self.add_lesson("new-lesson", "New lesson")
        self.assertNotEqual(release(), previous, "Discovery changes the runtime/catalog version")
        (self.root / "index.html").write_text('<head><base href="/wrong/"></head>')
        with self.assertRaisesRegex(ValueError, "base URL"):
            build_site(self.root)


if __name__ == "__main__":
    unittest.main()
