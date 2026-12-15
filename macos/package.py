# /// script
# requires-python = ">=3.10"
# dependencies = ["dmgbuild==2.0.0"]
# ///
"""Package the universal Mac build with a Finder installation shortcut."""

import hashlib
import json
import plistlib
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

from dmgbuild import build_dmg

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
APP = BUILD / "Tap4K.app"


def package() -> None:
    info = plistlib.loads((APP / "Contents/Info.plist").read_bytes())
    version = json.loads((ROOT / "package.json").read_text())["version"]
    if info["CFBundleIdentifier"] != "app.tap4k.studio" or info["CFBundleShortVersionString"] != version:
        raise ValueError("Run macos/build.sh for the current public version before packaging.")
    expected = {"Info.plist", "MacOS", "Resources", "_CodeSignature"}
    if {item.name for item in (APP / "Contents").iterdir()} != expected:
        raise ValueError("Expected the standalone build from macos/build.sh.")
    run(["codesign", "--verify", "--deep", "--strict", APP], check=True)
    run(["xcrun", "lipo", APP / "Contents/MacOS/Tap4K", "-verify_arch", "arm64", "x86_64"], check=True)

    image = BUILD / f"Tap4K-{version}-macOS.dmg"
    with TemporaryDirectory(dir=BUILD) as stage:
        run(["xcrun", "swift", ROOT / "macos/InstallerBackground.swift", stage], check=True)
        candidate = Path(stage) / image.name
        build_dmg(
            str(candidate),
            f"Tap4K {version}",
            settings={
                "files": [str(APP)],
                "symlinks": {"Applications": "/Applications"},
                "icon_locations": {"Tap4K.app": (150, 155), "Applications": (490, 155)},
                "icon_size": 100,
                "text_size": 14,
                "window_rect": ((160, 140), (640, 324)),
                "background": str(Path(stage) / "install.png"),
                "format": "UDZO",
            },
        )
        run(["hdiutil", "verify", "-quiet", candidate], check=True)
        candidate.replace(image)

    digest = hashlib.sha256(image.read_bytes()).hexdigest()
    image.with_suffix(".dmg.sha256").write_text(f"{digest}  {image.name}\n")
    print(f"Packaged {image.name}  {digest}")


if __name__ == "__main__":
    package()
