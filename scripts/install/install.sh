#!/usr/bin/env bash
# Installs the latest GateKeeper on macOS.
#   curl -fsSL https://raw.githubusercontent.com/amanverma21/GateKeeper/master/scripts/install/install.sh | bash
# Pin a version:  GATEKEEPER_VERSION=v0.1.1 bash install.sh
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
RELEASE="$(curl -fsSL "$API")"
URL="$(printf '%s' "$RELEASE" | grep -o "https://[^\"]*mac-$ARCH\.dmg" | head -n 1 || true)"
SUMS_URL="$(printf '%s' "$RELEASE" | grep -o 'https://[^"]*SHA256SUMS\.txt' | head -n 1 || true)"
if [ -z "$URL" ]; then
  echo "Could not find a macOS $ARCH download. Check https://github.com/$REPO/releases" >&2
  exit 1
fi

TMP="$(mktemp -d)"
MOUNT=""
cleanup() {
  if [ -n "$MOUNT" ]; then hdiutil detach "$MOUNT" -quiet 2>/dev/null || true; fi
  rm -rf "$TMP"
}
trap cleanup EXIT

NAME="$(basename "$URL")"
echo "Downloading $NAME..."
curl -fL --progress-bar "$URL" -o "$TMP/$NAME"

# Check the download against the checksums published with the release.
if [ -n "$SUMS_URL" ]; then
  EXPECTED="$(curl -fsSL "$SUMS_URL" | grep " $NAME\$" | awk '{print $1}' | head -n 1 || true)"
  ACTUAL="$(shasum -a 256 "$TMP/$NAME" | awk '{print $1}')"
  if [ -z "$EXPECTED" ] || [ "$EXPECTED" != "$ACTUAL" ]; then
    echo "The download does not match its published checksum. Not installing." >&2
    exit 1
  fi
  echo "Checksum OK."
else
  echo "Note: this release has no checksum file, so the download could not be verified." >&2
fi

echo "Installing to /Applications..."
MOUNT="$(hdiutil attach "$TMP/$NAME" -nobrowse -readonly | grep -o '/Volumes/.*' | head -n 1)"

# Ask a running GateKeeper to quit so it can put the network settings back, and wait for it.
if pgrep -x GateKeeper >/dev/null 2>&1; then
  pkill -x GateKeeper || true
  for _ in $(seq 1 20); do pgrep -x GateKeeper >/dev/null 2>&1 || break; sleep 0.5; done
fi

# Copy next to the old app first, then swap, so a failed copy never leaves you without an app.
rm -rf /Applications/GateKeeper.app.new
cp -R "$MOUNT/GateKeeper.app" /Applications/GateKeeper.app.new
rm -rf /Applications/GateKeeper.app
mv /Applications/GateKeeper.app.new /Applications/GateKeeper.app

# The app is not signed by Apple. Removing the download flag skips the "unidentified developer" prompt.
xattr -dr com.apple.quarantine /Applications/GateKeeper.app 2>/dev/null || true

echo "Done. Opening GateKeeper."
open /Applications/GateKeeper.app
