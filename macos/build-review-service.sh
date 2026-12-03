#!/bin/bash
# Called by the universal build and the isolated native test build.
set -euo pipefail
app=$1
stage=$2
project=$3
service_id=$4
shift 4
bundle="$app/Contents/XPCServices/CodexReview.xpc"
mkdir -p "$bundle/Contents/MacOS"
cp macos/CodexReview/Info.plist "$bundle/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string "$service_id" "$bundle/Contents/Info.plist"
plutil -insert Tap4KProject -string "$project" "$bundle/Contents/Info.plist"
plutil -insert Tap4KReviewService -string "$service_id" "$app/Contents/Info.plist"
slices=()
for arch in "$@"; do
  output="$stage/review-$arch"
  xcrun swiftc -O -swift-version 5 -target "$arch-apple-macos14.0" -module-cache-path "${TMPDIR:-/tmp}/tap4k-swift-modules" macos/CodexReview/main.swift macos/ReviewService.swift -o "$output"
  slices+=("$output")
done
xcrun lipo -create "${slices[@]}" -output "$bundle/Contents/MacOS/CodexReview"
codesign --force --sign - "$bundle"
