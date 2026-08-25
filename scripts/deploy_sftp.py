"""Deploy public Manikadolls assets to the project test server."""

from __future__ import annotations

import argparse
import os
from pathlib import Path, PurePosixPath

import paramiko


PROJECT_ROOT = Path(__file__).resolve().parents[1]
PUBLIC_ROOTS = (
    PROJECT_ROOT / "docs" / "concept-2",
    PROJECT_ROOT / "docs" / "vendor",
    PROJECT_ROOT / "blocks" / "organza-veils",
)
PUBLIC_SUFFIXES = {".html", ".css", ".js", ".jpg", ".jpeg", ".png", ".svg", ".webp"}


def read_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for raw_line in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def ensure_remote_dir(sftp: paramiko.SFTPClient, path: PurePosixPath) -> None:
    current = PurePosixPath("/") if path.is_absolute() else PurePosixPath()
    for part in path.parts:
        if part == "/":
            continue
        current /= part
        try:
            sftp.stat(str(current))
        except OSError:
            sftp.mkdir(str(current))


def public_files() -> list[Path]:
    return sorted(
        file
        for root in PUBLIC_ROOTS
        for file in root.rglob("*")
        if file.is_file() and file.suffix.lower() in PUBLIC_SUFFIXES
    )


def main() -> None:
    default_credentials = (
        Path(os.environ["LOCALAPPDATA"])
        / "CrazyAssistant"
        / "creds"
        / "card-177.env"
    )
    parser = argparse.ArgumentParser()
    parser.add_argument("--credentials", type=Path, default=default_credentials)
    args = parser.parse_args()
    config = read_env(args.credentials)

    transport = paramiko.Transport((config["SFTP_HOST"], int(config["SFTP_PORT"])))
    transport.connect(username=config["SFTP_USER"], password=config["SFTP_PASSWORD"])
    uploaded = 0

    try:
        with paramiko.SFTPClient.from_transport(transport) as sftp:
            destination_root = PurePosixPath(config["SFTP_DIR"])
            ensure_remote_dir(sftp, destination_root)

            for local_file in public_files():
                relative = PurePosixPath(local_file.relative_to(PROJECT_ROOT).as_posix())
                remote_file = destination_root / relative
                ensure_remote_dir(sftp, remote_file.parent)
                sftp.put(str(local_file), str(remote_file))
                uploaded += 1
    finally:
        transport.close()

    print(f"Uploaded {uploaded} public files to the test server.")


if __name__ == "__main__":
    main()
