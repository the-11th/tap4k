#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage=$(mktemp -d "${TMPDIR:-/tmp}/tap4k-check.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
qa="$stage/Tap4KCheck.app"
mkdir -p "$qa/Contents/MacOS" "$qa/Contents/Resources"
cp -R dist "$qa/Contents/Resources/Studio"
cp macos/tests/fixtures/custom-cover.png "$qa/Contents/Resources/custom-cover.png"
cp macos/tests/fixtures/tempo-switch.mp3 "$qa/Contents/Resources/Offline check.mp3"
cp macos/desktop.css "$qa/Contents/Resources/Studio/desktop.css"
/usr/bin/sed -i '' 's|</head>|<link rel="stylesheet" href="./desktop.css"></head>|' "$qa/Contents/Resources/Studio/index.html"
cp macos/Info.plist "$qa/Contents/Info.plist"
/usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier app.tap4k.offlinecheck' "$qa/Contents/Info.plist"
bash macos/build-review-service.sh "$qa" "$stage" "${TAP4K_CODEX_PROJECT:-$PWD}" app.tap4k.offlinecheck.review-service "$(uname -m)"
xcrun swiftc -swift-version 5 -target "$(uname -m)-apple-macos14.0" -module-cache-path "${TMPDIR:-/tmp}/tap4k-swift-modules" macos/tests/{main,ReviewFixture,Lifecycle}.swift macos/{Application,PlayerWindow,BeatmapReviewer,CodexConnection,ReviewService,LocalBeatmaps,LocalResources}.swift -o "$qa/Contents/MacOS/Tap4K"
codesign --force --sign - --entitlements macos/entitlements.plist "$qa"
if [[ "${TAP4K_TEST_FINDER:-0}" == 1 ]]; then
  result="$stage/workflow.log"
  touch "$result"
  open -n -W --stdout "$result" --stderr "$result" --env TAP4K_TEST_REVIEW=1 --env TAP4K_TEST_BACKGROUND=1 --env "TAP4K_TEST_CODEX=${TAP4K_TEST_CODEX:-0}" "$qa"
  cat "$result"
  grep -q 'Mac offline workflow passed' "$result"
else
  "$qa/Contents/MacOS/Tap4K"
fi
