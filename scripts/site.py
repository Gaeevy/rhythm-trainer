"""Package versioned assets for FastAPI."""

from __future__ import annotations

import argparse
import hashlib
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def build_site(root: Path, *, output: Path) -> Path:
    """Package versioned assets in a new directory outside the sources."""
    names = ("index.html", "style.css", "src", "config", "assets")
    for name in names:
        path = root / name
        if not path.exists():
            raise ValueError(f"Missing site asset: {name}")
        if path.is_symlink() or any(item.is_symlink() for item in path.rglob("*")):
            raise ValueError(f"Site assets must not contain symbolic links: {name}")
    html = (root / "index.html").read_text(encoding="utf-8")
    if "<head>" not in html or "<base " in html:
        raise ValueError("index.html must have a head and no existing base URL")
    if any(output.resolve().is_relative_to((root / name).resolve()) for name in names):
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
    digest = hashlib.sha256(html.encode("utf-8"))
    for path in sorted(item for item in runtime.rglob("*") if item.is_file()):
        name = path.relative_to(runtime).as_posix().encode("utf-8")
        body = path.read_bytes()
        digest.update(len(name).to_bytes(8, "big") + name)
        digest.update(len(body).to_bytes(8, "big") + body)
    version = digest.hexdigest()[:16]
    runtime.rename(runtime.with_name(version))
    head = f'<head>\n  <base href="./runtime/{version}/">'
    html = html.replace("<head>", head, 1)
    (output / "index.html").write_text(html, encoding="utf-8")
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    print(build_site(ROOT, output=parser.parse_args().output))
