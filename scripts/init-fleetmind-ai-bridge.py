"""Create a private local service credential outside the Git repository."""
from pathlib import Path
import os
import re
import secrets
import stat

folder = Path.home() / ".fleetmind-ai"
folder.mkdir(mode=0o700, exist_ok=True)
if folder.is_symlink() or not folder.is_dir() or folder.stat().st_uid != os.getuid() or folder.stat().st_mode & 0o077:
    raise SystemExit("The private bridge directory must be owned by you with mode 700. Review ~/.fleetmind-ai.")
key = folder / "command-bridge.key"
try:
    fd = os.open(key, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
except FileExistsError:
    props = key.lstat()
    if not stat.S_ISREG(props.st_mode) or props.st_uid != os.getuid() or props.st_mode & 0o077 or not re.fullmatch(r"[a-f0-9]{64}", key.read_text().strip()):
        raise SystemExit("Existing bridge key is invalid or not private. Review it before continuing.")
    print("Private AI bridge key already exists. No changes.")
else:
    with os.fdopen(fd, "w") as f:
        f.write(secrets.token_hex(32) + "\n")
    print("Private AI bridge key created. Not printed and not stored in the project.")
