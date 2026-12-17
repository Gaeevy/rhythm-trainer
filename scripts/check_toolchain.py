"""Verify that installed tools match their canonical version files."""

import json
import re
import subprocess
import sys
import sysconfig
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VERSION_PATTERN = re.compile(r"\d+\.\d+\.\d+")


def command_version(command: str) -> str:
    """Read the semantic version from a tool's --version output."""
    output = subprocess.check_output([command, "--version"], text=True).strip()
    match = VERSION_PATTERN.search(output)
    if match is None:
        raise ValueError(f"{command}: could not read a version from {output!r}")
    return match.group()


def main() -> None:
    """Check tool pins, Python runtime, and supported Python minor version."""
    versions = dict(line.split() for line in (ROOT / ".tool-versions").read_text().splitlines())
    python = (ROOT / ".python-version").read_text().strip()
    python_parts = python.split(".")
    if len(python_parts) not in (2, 3) or not all(part.isdigit() for part in python_parts):
        raise SystemExit(
            f".python-version: expected MAJOR.MINOR or MAJOR.MINOR.PATCH, found {python!r}"
        )
    minor = ".".join(python_parts[:2])
    node_major = int(versions["nodejs"].split(".")[0])
    node_range = f">={node_major} <{node_major + 1}"
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text())
    package = json.loads((ROOT / "package.json").read_text())
    package_lock = json.loads((ROOT / "package-lock.json").read_text())
    checks = [
        ("requires-python", pyproject["project"]["requires-python"], f"=={minor}.*"),
        (
            "Python runtime",
            ".".join(map(str, sys.version_info[: len(python_parts)])),
            python,
        ),
        ("Python implementation", sys.implementation.name, "cpython"),
        ("Python release", sys.version_info.releaselevel, "final"),
        (
            "Python build",
            "free-threaded" if sysconfig.get_config_var("Py_GIL_DISABLED") else "standard",
            "standard",
        ),
        ("Node.js", command_version("node"), versions["nodejs"]),
        ("package.json engines.node", package["engines"]["node"], node_range),
        (
            "package-lock.json engines.node",
            package_lock["packages"][""]["engines"]["node"],
            node_range,
        ),
        ("uv", command_version("uv"), versions["uv"]),
        ("Task", command_version("task"), versions["task"]),
    ]
    errors = [
        f"{name}: expected {expected}, found {actual}"
        for name, actual, expected in checks
        if actual != expected
    ]
    if errors:
        raise SystemExit("\n".join(errors))
    print("Toolchain matches the version pins.")


if __name__ == "__main__":
    main()
