"""Configure the backend database and browser origin."""

import os
import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

LOCAL_DATABASE_DIR = Path(__file__).resolve().parent.parent / ".rhythm-trainer"
DATABASE_NAME = "rhythm-trainer.sqlite3"
RAILWAY_HEALTH_HOST = "healthcheck.railway.app"


@dataclass(frozen=True)
class Settings:
    """Hold the database directory and the one origin allowed to use the app."""

    database_dir: Path
    origin: str
    local: bool = False

    def __post_init__(self) -> None:
        origin = urlsplit(self.origin)
        if (
            origin.scheme != ("http" if self.local else "https")
            or not re.fullmatch(r"[a-z0-9.-]+(?::[0-9]+)?", origin.netloc)
            or origin.port == 0
            or (not self.local and origin.port == 443)
            or self.origin != f"{origin.scheme}://{origin.netloc}"
            or (self.local and origin.hostname != "localhost")
        ):
            raise ValueError(
                "Configure a canonical HTTPS origin, or use explicit loopback development."
            )

    @property
    def host(self) -> str:
        """Return the host and optional port as sent by the browser."""
        return urlsplit(self.origin).netloc

    @property
    def database(self) -> Path:
        """Return the database file in the configured directory."""
        return self.database_dir / DATABASE_NAME

    @classmethod
    def from_environment(cls) -> Settings:
        """Require the Railway volume path and public origin for production."""
        directory = os.environ.get("RAILWAY_VOLUME_MOUNT_PATH")
        origin = os.environ.get("RHYTHM_TRAINER_ORIGIN")
        if not directory or not Path(directory).is_absolute() or not origin:
            raise RuntimeError("Set RAILWAY_VOLUME_MOUNT_PATH and RHYTHM_TRAINER_ORIGIN.")
        return cls(Path(directory), origin)

    @classmethod
    def development(cls, port: int = 8000, database_dir: Path | None = None) -> Settings:
        """Use a private local directory and one loopback origin."""
        if database_dir is None:
            database_dir = LOCAL_DATABASE_DIR
            database_dir.mkdir(mode=0o700, exist_ok=True)
        return cls(database_dir, f"http://localhost:{port}", local=True)
