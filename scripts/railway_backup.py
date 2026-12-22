"""Save a verified production snapshot on the operator's Mac."""

import hashlib
import json
import os
import re
import secrets
import subprocess
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from backend.backup import verify

SERVICE = "rhythm-trainer"
VOLUME = "rhythm-trainer-volume"
DATABASE = "/data/rhythm-trainer.sqlite3"


def railway(*args: str) -> str:
    """Capture CLI output without logging project metadata."""
    return subprocess.run(
        ["railway", *args], check=True, text=True, stdout=subprocess.PIPE
    ).stdout.strip()


def deployment() -> tuple[str, str]:
    """Require one healthy deployment and the expected mounted volume."""
    project = json.loads(railway("status", "--json"))
    if project["name"] != SERVICE:
        raise RuntimeError("Unexpected Railway project.")
    (env,) = (
        e["node"] for e in project["environments"]["edges"] if e["node"]["name"] == "production"
    )
    (app,) = (
        s["node"] for s in env["serviceInstances"]["edges"] if s["node"]["serviceName"] == SERVICE
    )
    (volume,) = (
        v["node"]
        for v in env["volumeInstances"]["edges"]
        if v["node"]["serviceId"] == app["serviceId"]
    )
    (active,) = app["activeDeployments"]
    if (
        app["source"]["repo"] != "Gaeevy/rhythm-trainer"
        or active["status"] != "SUCCESS"
        or volume["volume"]["name"] != VOLUME
        or volume["mountPath"] != "/data"
        or volume["state"] != "READY"
        or volume["isPendingDeletion"]
    ):
        raise RuntimeError("Unexpected Railway deployment or volume.")
    return str(UUID(active["id"])), (active.get("meta") or {}).get("commitHash") or "unknown"


def backup(directory: Path) -> Path:
    """Publish a verified copy and remove only its matching remote snapshot."""
    target = deployment()
    deployment_id, revision = target
    now = datetime.now(UTC)
    name = f"rhythm-trainer-backup-{now:%Y-%m-%d_%H%M%S}-{secrets.token_hex(4)}.sqlite3"
    remote = f"/data/{name}"
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(dir=directory, prefix=".incoming-"))
    local = staging / name
    final = directory / name
    guard = (
        'cd /app && test "$RAILWAY_VOLUME_MOUNT_PATH" = /data '
        f'&& test "$RAILWAY_DEPLOYMENT_ID" = {deployment_id} && test -f {DATABASE} && '
    )
    print(f"Remote snapshot: {remote}\nStaging: {staging}", flush=True)
    result = railway(
        "ssh",
        guard
        + f".venv/bin/python -m backend.backup snapshot {DATABASE} {remote} && sha256sum {remote}",
    )
    match = re.search(rf"^([0-9a-f]{{64}})  {re.escape(remote)}$", result, re.MULTILINE)
    if not match:
        raise RuntimeError("Missing server checksum. Check the linked service and deployment.")
    digest = match[1]
    railway("volume", "files", "--volume", VOLUME, "download", f"/{name}", str(local))
    local.chmod(0o600)
    with local.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise RuntimeError("Checksum mismatch. Preserved both copies.")
    verify(local)
    final.hardlink_to(local)
    local.unlink()
    staging.rmdir()
    receipt_path = final.with_suffix(".txt")
    receipt_path.touch(mode=0o600, exist_ok=False)
    with receipt_path.open("w") as receipt:
        receipt.write(
            f"UTC {now.isoformat()}\nSHA256 {digest}\nDeployment {deployment_id}\nCommit {revision}\n"
        )
    print(f"Verified {final} ({final.stat().st_size} bytes)\nSHA256 {digest}", flush=True)
    if deployment() != target:
        raise RuntimeError("Deployment changed. Remote snapshot retained.")
    cleanup = (
        f'test "$(sha256sum {remote})" = "{digest}  {remote}" '
        f"&& rm -- {remote} && test ! -e {remote} && echo cleaned"
    )
    if not railway("ssh", guard + cleanup).endswith("cleaned"):
        raise RuntimeError("Remote cleanup not confirmed.")
    print("Remote snapshot removed.")
    return final


if __name__ == "__main__":
    os.umask(0o077)
    backup(Path.home() / "Documents/Backups/Rhythm Trainer/SQLite")
