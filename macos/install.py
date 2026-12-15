"""Install a signed local build, preserving the current library's sandbox."""

import ctypes
import os
import plistlib
import re
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build/Tap4K.app"
APPLICATION = Path("/Applications/Tap4K.app")


def identity(bundle: Path) -> str:
    if bundle.is_symlink():
        raise ValueError(f"Unexpected symbolic link at {bundle}")
    with (bundle / "Contents/Info.plist").open("rb") as file:
        info = plistlib.load(file)
    identifier = info["CFBundleIdentifier"]
    if (
        info.get("CFBundleExecutable") != "Tap4K"
        or info.get("CFBundleName") != "Tap4K"
        or not re.fullmatch(r"app\.[a-z][a-z0-9-]*\.studio", identifier)
    ):
        raise ValueError(f"Unexpected bundle at {bundle}")
    run(["codesign", "--verify", "--strict", bundle], check=True)
    return identifier


def exchange(a: Path, b: Path) -> None:
    # RENAME_SWAP keeps the installed app available throughout replacement.
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.renamex_np(os.fsencode(a), os.fsencode(b), 2):
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error))


def install(source: Path, destination: Path) -> None:
    new_id = identity(source)
    with TemporaryDirectory(prefix=".tap4k-install-", dir=destination.parent) as folder:
        staged = Path(folder) / destination.name
        run(["/usr/bin/ditto", source, staged], check=True)
        if not destination.exists() and not destination.is_symlink():
            identity(staged)
            staged.rename(destination)
            return

        previous_id = identity(destination)
        if previous_id != new_id:
            run(
                [
                    "/usr/libexec/PlistBuddy", "-c", "Set :CFBundleIdentifier " + previous_id,
                    staged / "Contents/Info.plist",
                ],
                check=True,
            )
            run(
                [
                    "codesign", "--force", "--sign", "-", "--entitlements",
                    ROOT / "macos/entitlements.plist", staged,
                ],
                check=True,
            )
        if identity(staged) != previous_id:
            raise ValueError("The update would change the local library identity")
        exchange(staged, destination)
        try:
            identity(destination)
        except Exception:
            exchange(staged, destination)
            raise


if __name__ == "__main__":
    install(BUILD, APPLICATION)
    print(f"Installed {APPLICATION}")
