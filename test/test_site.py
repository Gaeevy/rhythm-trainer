"""Checks for assessment revisions and versioned FastAPI assets."""

import tempfile
import unittest
from pathlib import Path

from backend.lessons import assessment_revision
from scripts.site import build_site


class SiteTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)

    def test_revision_tracks_assessable_content(self) -> None:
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

    def test_build_copies_only_runtime_files_into_new_directory(self) -> None:
        for name in ("src", "config", "assets"):
            (self.root / name).mkdir()
            (self.root / name / "asset.js").write_text("test")
            (self.root / name / ".secret").write_text("private")
        for name in ("index.html", "style.css", "AGENTS.md", "private.txt"):
            (self.root / name).write_text("test")
        (self.root / "index.html").write_text(
            "<!doctype html><html><head></head><body></body></html>"
        )
        (self.root / "lessons").mkdir()
        (self.root / "lessons/example.json").touch()
        output = build_site(self.root, output=self.root / "site")
        runtime = next((output / "runtime").iterdir())
        self.assertFalse((runtime / "generated").exists())
        self.assertTrue((runtime / "assets/asset.js").exists())
        self.assertFalse((runtime / "lessons").exists())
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
        self.assertTrue((output / "stale.txt").exists())
        with self.assertRaises(FileExistsError):
            build_site(self.root, output=output)
        with self.assertRaisesRegex(ValueError, "outside the runtime sources"):
            build_site(self.root, output=self.root / "assets/site")
        (self.root / "assets/link").symlink_to(self.root / "private.txt")
        with self.assertRaisesRegex(ValueError, "symbolic links"):
            build_site(self.root, output=self.root / "site")
        self.assertTrue((output / "index.html").exists())

    def test_release_paths_are_deterministic_and_change_with_every_runtime_input(self) -> None:
        for name in ("src", "config", "assets"):
            (self.root / name).mkdir()
            (self.root / name / "asset.js").write_text("original")
        (self.root / "index.html").write_text("<html><head></head></html>")
        (self.root / "style.css").write_text("original")

        def release() -> str:
            base = Path(tempfile.mkdtemp(dir=self.root))
            output = build_site(self.root, output=base / "site")
            return next((output / "runtime").iterdir()).name

        previous = release()
        self.assertEqual(release(), previous)
        for name in (
            "style.css",
            "src/asset.js",
            "assets/asset.js",
            "config/asset.js",
            "index.html",
        ):
            path = self.root / name
            path.write_text(path.read_text() + "\n")
            current = release()
            self.assertNotEqual(current, previous, name)
            previous = current
        (self.root / "index.html").write_text('<head><base href="/wrong/"></head>')
        with self.assertRaisesRegex(ValueError, "base URL"):
            build_site(self.root, output=self.root / "site")


if __name__ == "__main__":
    unittest.main()
