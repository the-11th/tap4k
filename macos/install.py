"""Install the signed local build, preserving an existing Tap4K library's sandbox."""
import ctypes
import os
from pathlib import Path
import plistlib
import re
from subprocess import run
from tempfile import TemporaryDirectory

repo = Path(__file__).resolve().parents[1]
source = repo / "build/Tap4K.app"
installed = Path("/Applications/Tap4K.app")


def identity(bundle):
    if bundle.is_symlink():
        raise ValueError(f"Unexpected symbolic link at {bundle}")
    with (bundle / "Contents/Info.plist").open("rb") as file:
        info = plistlib.load(file)
    identifier = info["CFBundleIdentifier"]
    if (info.get("CFBundleExecutable") != "Tap4K" or info.get("CFBundleName") != "Tap4K"
            or not re.fullmatch(r"app\.[a-z][a-z0-9-]*\.studio", identifier)):
        raise ValueError(f"Unexpected bundle at {bundle}")
    run(["codesign", "--verify", "--strict", bundle], check=True)
    return identifier


def exchange(a, b):
    # RENAME_SWAP keeps the installed app available throughout replacement.
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.renamex_np(os.fsencode(a), os.fsencode(b), 2):
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error))


new_id = identity(source)
with TemporaryDirectory(prefix=".tap4k-install-", dir=installed.parent) as folder:
    staged = Path(folder) / installed.name
    run(["/usr/bin/ditto", source, staged], check=True)
    if installed.exists():
        previous_id = identity(installed)
        if previous_id != new_id:
            run(["/usr/libexec/PlistBuddy", "-c", "Set :CFBundleIdentifier " + previous_id,
                 staged / "Contents/Info.plist"], check=True)
            helper = staged / "Contents/XPCServices/CodexReview.xpc"
            service_id = previous_id + ".review-service"
            run(["plutil", "-replace", "Tap4KReviewService", "-string", service_id,
                 staged / "Contents/Info.plist"], check=True)
            run(["plutil", "-replace", "CFBundleIdentifier", "-string", service_id,
                 helper / "Contents/Info.plist"], check=True)
            run(["codesign", "--force", "--sign", "-", helper], check=True)
            run(["codesign", "--force", "--sign", "-", "--entitlements",
                 repo / "macos/entitlements.plist", staged], check=True)
        if identity(staged) != previous_id:
            raise ValueError("The update would change the local library identity")
        exchange(staged, installed)
        try:
            identity(installed)
        except Exception:
            exchange(staged, installed)
            raise
    else:
        identity(staged)
        staged.rename(installed)
print(f"Installed {installed}")
