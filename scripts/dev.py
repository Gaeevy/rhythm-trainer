"""Build and serve the frontend through the local FastAPI service."""

import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

from backend.app import create_app
from scripts.site import ROOT, build_site


def serve(output: Path, port: int) -> None:
    """Package the app at a new path and serve it on loopback."""
    site = build_site(ROOT, output=output, backend=True)
    uvicorn.run(create_app(site), host="127.0.0.1", port=port)


def main() -> None:
    """Run the local server with a temporary or explicitly named build."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--output", type=Path, help="new directory for the packaged site")
    args = parser.parse_args()
    if args.output is not None:
        serve(args.output, args.port)
    else:
        with TemporaryDirectory(prefix="rhythm-trainer-dev-") as directory:
            serve(Path(directory) / "site", args.port)


if __name__ == "__main__":
    main()
