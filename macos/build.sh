#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage=$(mktemp -d "${TMPDIR:-/tmp}/tap4k-build.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/Tap4K.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$stage/icon.iconset" build
cp -R dist "$app/Contents/Resources/Studio"
cp macos/desktop.css "$app/Contents/Resources/Studio/desktop.css"
/usr/bin/sed -i '' 's|</head>|<link rel="stylesheet" href="./desktop.css"></head>|' "$app/Contents/Resources/Studio/index.html"
cp macos/Info.plist "$app/Contents/Info.plist"
export CLANG_MODULE_CACHE_PATH="${TMPDIR:-/tmp}/tap4k-swift-modules"
bash macos/build-review-service.sh "$app" "$stage" "${TAP4K_CODEX_PROJECT:-$PWD}" app.tap4k.studio.review-service arm64 x86_64
for arch in arm64 x86_64; do
  xcrun swiftc -O -swift-version 5 -target "$arch-apple-macos14.0" -module-cache-path "$CLANG_MODULE_CACHE_PATH" macos/{main,Application,PlayerWindow,BeatmapReviewer,CodexConnection,ReviewService,LocalBeatmaps,LocalResources}.swift -o "$stage/$arch"
done
xcrun lipo -create "$stage/arm64" "$stage/x86_64" -output "$app/Contents/MacOS/Tap4K"
xcrun swift -module-cache-path "$CLANG_MODULE_CACHE_PATH" macos/AppIcon.swift "$stage/icon.iconset"
iconutil -c icns "$stage/icon.iconset" -o "$app/Contents/Resources/Tap4K.icns"
codesign --force --sign - --entitlements macos/entitlements.plist "$app"
codesign --verify --strict "$app"
# Replace only a previous Tap4K build. Keep it available if a move fails.
if [[ -e build/Tap4K.app ]]; then
  previous_executable=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' build/Tap4K.app/Contents/Info.plist)
  [[ "$previous_executable" == "Tap4K" ]] || { echo "Unexpected app in build directory" >&2; exit 1; }
  mv build/Tap4K.app "$stage/previous.app"
fi
if ! mv "$app" build/Tap4K.app; then
  [[ ! -d "$stage/previous.app" ]] || mv "$stage/previous.app" build/Tap4K.app
  exit 1
fi
echo "Built $PWD/build/Tap4K.app"
