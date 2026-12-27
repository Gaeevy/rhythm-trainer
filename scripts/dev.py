"""Build and serve the frontend through the local FastAPI service."""

import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

from backend.app import create_app
from backend.config import Settings
from scripts.dev_catalog import seed_local
from scripts.site import ROOT, build_site


def serve(output: Path, port: int, database_dir: Path | None, regressions: bool) -> None:
    """Package the app at a new path and serve it on loopback."""
    site = build_site(ROOT, output=output)
    settings = Settings.development(port, database_dir)
    seed_local(settings, regressions=regressions)
    app = create_app(site, settings=settings)
    uvicorn.run(app, host="127.0.0.1", port=port, proxy_headers=False)


def main() -> None:
    """Run the local server with a temporary or explicitly named build."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--output", type=Path, help="new directory for the packaged site")
    parser.add_argument("--db-dir", type=Path, help="existing directory for local SQLite data")
    parser.add_argument("--regressions", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.output is not None:
        serve(args.output, args.port, args.db_dir, args.regressions)
    else:
        with TemporaryDirectory(prefix="rhythm-trainer-dev-") as directory:
            serve(Path(directory) / "site", args.port, args.db_dir, args.regressions)


if __name__ == "__main__":
    main()
