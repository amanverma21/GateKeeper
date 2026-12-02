#!/usr/bin/env bash
# Installs the latest GateKeeper on macOS.
#   curl -fsSL https://raw.githubusercontent.com/amanverma21/GateKeeper/master/install.sh | bash
# Pin a version:  GATEKEEPER_VERSION=v0.1.0 bash install.sh
set -euo pipefail

REPO="amanverma21/GateKeeper"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This script is for macOS. On Windows use install.ps1 (see the README)." >&2
  exit 1
fi

case "$(uname -m)" in
  arm64) ARCH="arm64" ;;
  x86_64) ARCH="x64" ;;
  *) echo "Unsupported CPU: $(uname -m)" >&2; exit 1 ;;
esac

if [ -n "${GATEKEEPER_VERSION:-}" ]; then
  API="https://api.github.com/repos/$REPO/releases/tags/$GATEKEEPER_VERSION"
else
  API="https://api.github.com/repos/$REPO/releases/latest"
fi

echo "Finding the latest GateKeeper for macOS ($ARCH)..."
URL="$(curl -fsSL "$API" | grep -o "https://[^\"]*mac-$ARCH\.dmg" | head -n 1 || true)"
if [ -z "$URL" ]; then
  echo "Could not find a macOS $ARCH download. Check https://github.com/$REPO/releases" >&2
  exit 1
fi

TMP="$(mktemp -d)"
MOUNT=""
cleanup() {
  [ -n "$MOUNT" ] && hdiutil detach "$MOUNT" -quiet 2>/dev/null || true
  rm -rf "$TMP"
}
trap cleanup EXIT

echo "Downloading $(basename "$URL")..."
curl -fL --progress-bar "$URL" -o "$TMP/GateKeeper.dmg"

echo "Installing to /Applications..."
MOUNT="$(hdiutil attach "$TMP/GateKeeper.dmg" -nobrowse -readonly | grep -o '/Volumes/.*' | head -n 1)"
pkill -x GateKeeper 2>/dev/null || true
rm -rf /Applications/GateKeeper.app
cp -R "$MOUNT/GateKeeper.app" /Applications/
# The app is not signed. Removing the download flag skips the "unidentified developer" prompt.
xattr -dr com.apple.quarantine /Applications/GateKeeper.app 2>/dev/null || true

echo "Done. Opening GateKeeper."
open /Applications/GateKeeper.app
