"""Exercise the production backup workflow without Railway access."""

import hashlib
import shutil
from pathlib import Path

import pytest

from backend.backup import snapshot, verify
from backend.config import Settings
from backend.db import initialize_database
from scripts import railway_backup as runner


@pytest.mark.parametrize("failure", [None, "transfer", "deployment"])
def test_backup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, failure: str | None) -> None:
    settings = Settings.development(database_dir=tmp_path)
    initialize_database(settings)
    directory = tmp_path / "Documents"
    remote = tmp_path / "server-copy"
    deployments = iter(["original", "changed" if failure == "deployment" else "original"])
    monkeypatch.setattr(runner, "deployment", lambda: (next(deployments), "revision"))

    def railway(*args: str) -> str:
        if args[0] == "volume":
            assert args[1:5] == ("files", "--volume", runner.VOLUME, "download")
            destination = Path(args[-1])
            assert args[-2] == "/" + destination.name
            shutil.copyfile(remote, destination)
            if failure == "transfer":
                destination.write_bytes(b"partial")
            return ""
        assert args[0] == "ssh"
        if "snapshot " in args[1]:
            snapshot(settings.database, remote)
            name = args[1].split()[-1]
            return f"{hashlib.sha256(remote.read_bytes()).hexdigest()}  {name}"
        assert failure is None
        (published,) = directory.glob("*.sqlite3")
        verify(published)
        digest = hashlib.sha256(published.read_bytes()).hexdigest()
        assert digest in published.with_suffix(".txt").read_text()
        assert digest in args[1] and f"rm -- /data/{published.name} &&" in args[1]
        remote.unlink()
        return "cleaned"

    monkeypatch.setattr(runner, "railway", railway)
    if failure:
        with pytest.raises(
            RuntimeError, match="Checksum" if failure == "transfer" else "Deployment"
        ):
            runner.backup(directory)
        assert remote.exists()
        assert len(list(directory.glob("*.sqlite3"))) == int(failure == "deployment")
    else:
        saved = runner.backup(directory)
        assert not remote.exists()
        assert saved.stat().st_mode & 0o777 == 0o600
        assert saved.with_suffix(".txt").stat().st_mode & 0o777 == 0o600
        assert not list(directory.glob(".incoming-*"))
    verify(settings.database)


def test_wrong_project_stops_before_ssh(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    def railway(*args: str) -> str:
        assert args == ("status", "--json")
        return '{"name":"other"}'

    monkeypatch.setattr(runner, "railway", railway)
    with pytest.raises(RuntimeError, match="project"):
        runner.backup(tmp_path)
    assert not list(tmp_path.iterdir())
