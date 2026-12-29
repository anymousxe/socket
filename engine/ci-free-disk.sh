#!/usr/bin/env bash
# Make room on a throwaway GitHub Mac. Do not run this on a computer you care about.
set -uo pipefail
[ "${GITHUB_ACTIONS:-}" = "true" ] || { echo "error: only for GitHub runners" >&2; exit 1; }

echo "before:"; df -h /

# Chromium needs the iOS simulator runtime, so only the other platforms' runtimes go.
xcrun simctl runtime list -j 2>/dev/null | python3 -c '
import json, sys
for key, runtime in json.load(sys.stdin).items():
    if "iphonesimulator" not in runtime.get("platformIdentifier", "iphonesimulator"):
        print(key)
' | while read -r id; do xcrun simctl runtime delete "$id" || true; done
xcrun simctl delete all >/dev/null 2>&1 || true

selected="$(xcode-select -p)"
selected="$(cd "${selected%/Contents/Developer}" && pwd -P)"
for app in /Applications/Xcode*.app; do
  [ -L "$app" ] && continue
  [ "$(cd "$app" && pwd -P)" = "$selected" ] || sudo rm -rf "$app"
done

sudo rm -rf "$HOME/Library/Android" "$HOME/Library/Developer/CoreSimulator/Caches" \
  /Library/Developer/CoreSimulator/Caches /usr/local/share/dotnet "$HOME/.dotnet" "$HOME/hostedtoolcache/CodeQL"
sleep 60

echo "after:"; df -h /
