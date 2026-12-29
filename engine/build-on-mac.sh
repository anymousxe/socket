#!/usr/bin/env bash
# Build Socket's Blink engine for a sideloaded iPhone and pack an unsigned IPA.
# Run on a Mac with Xcode 26 or newer. Safe to run again after a failure.
# CI sets SOCKET_BUILD_SECONDS to stop the compile early; exit code 75 means "run me again".
#
# Output today is content_shell (Blink's plain test browser). Socket's own
# interface is not connected to it yet.
#
# The changes that let Blink run without Apple's browser entitlements (one
# process, no JIT) are the BSD-3 patches from github.com/Mr-Drinking/Chromium-iOS.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="${SOCKET_WORK:-$HOME/socket-chromium}"
port_url=https://github.com/Mr-Drinking/Chromium-iOS.git
port_rev=503072cbda8cd677212818260efa599b11156679

die() { echo "error: $*" >&2; exit 1; }
[ "$(uname)" = "Darwin" ] || die "this has to run on macOS"
xcodebuild -version >/dev/null 2>&1 || die "install Xcode, open it once, and select it with xcode-select"
mkdir -p "$work"
free_gb=$(df -g "$work" | awk 'NR==2 {print $4}')
need_gb="${SOCKET_MIN_FREE_GB:-150}"
[ -d "$work/src/out" ] || [ "$free_gb" -ge "$need_gb" ] || die "need about $need_gb GB free, found ${free_gb} GB"

port="$work/port"
if [ ! -d "$port/.git" ]; then git clone "$port_url" "$port"; fi
git -C "$port" checkout -q "$port_rev"

# The port's scripts pin the Chromium revision the patches were written for.
export CHROMIUM_DIR="$work" DEPOT_TOOLS_DIR="$work/depot_tools"
export PATH="$work/depot_tools:$work/depot_tools/python-bin:$PATH"

# Patch once only: applying again would touch files and recompile everything.
if [ ! -f "$work/.patched-$port_rev" ]; then
  bash "$port/scripts/01-fetch-chromium.sh"
  bash "$port/scripts/02-apply-patches.sh"
  touch "$work/.patched-$port_rev"
fi

cd "$work/src"
mkdir -p out/socket
cmp -s "$here/args.gn" out/socket/args.gn || cp "$here/args.gn" out/socket/args.gn
gn gen out/socket
if [ -n "${SOCKET_BUILD_SECONDS:-}" ]; then
  started=$(date +%s)
  code=0
  gtimeout -k 5m -s INT "$SOCKET_BUILD_SECONDS" autoninja -C out/socket content_shell || code=$?
  if [ "$code" -ne 0 ]; then
    [ $(( $(date +%s) - started )) -ge "$SOCKET_BUILD_SECONDS" ] && exit 75
    exit "$code"
  fi
else
  autoninja -C out/socket content_shell
fi

app=out/socket/content_shell.app
[ -d "$app" ] || die "build finished but $app is missing"
stage="$(mktemp -d)"
mkdir "$stage/Payload"
cp -R "$app" "$stage/Payload/"
# Everything runs in one process, so helper extensions are dead weight that
# would each use up an App ID on a free Apple account.
rm -rf "$stage"/Payload/*.app/PlugIns "$stage"/Payload/*.app/Extensions
(cd "$stage" && zip -qry "$work/socket-unsigned.ipa" Payload)
rm -rf "$stage"

echo "chromium revision: $(git rev-parse HEAD)"
echo "built: $work/socket-unsigned.ipa"
