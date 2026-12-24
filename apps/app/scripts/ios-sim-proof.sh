#!/usr/bin/env bash
# Photographs the Live Activity in an iPhone simulator. Run by .github/workflows/ios-sim.yml on a
# macOS runner, after the unsigned simulator build; never on a developer's machine.
#   ios-sim-proof.sh <path to Lyftr.app> <output folder>
set -uo pipefail

APP="$1"
OUT="$2"
BUNDLE_ID="local.lyftr.app"
DEVICE_NAME="${SIM_DEVICE:-iPhone 17 Pro}"
mkdir -p "$OUT"

shot() { xcrun simctl io "$UDID" screenshot "$OUT/$1.png" >/dev/null 2>&1 && echo "shot $1" || echo "shot $1 FAILED"; }

xcrun simctl list devices available > "$OUT/devices.txt"
# The newest installed iOS runtime that has the device.
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
name = sys.argv[1]
best = None
for runtime, devices in json.load(sys.stdin)["devices"].items():
    m = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not m:
        continue
    version = (int(m.group(1)), int(m.group(2)))
    for d in devices:
        if d["name"] == name and (best is None or version > best[0]):
            best = (version, d["udid"])
print(best[1] if best else "")
' "$DEVICE_NAME")
if [ -z "$UDID" ]; then echo "no simulator named $DEVICE_NAME"; exit 1; fi
echo "simulator $UDID"

xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b || exit 1
xcrun simctl install "$UDID" "$APP" || exit 1
xcrun simctl launch "$UDID" "$BUNDLE_ID" || exit 1

# Gate: the app must still be running ten seconds after launch.
sleep 10
if ! xcrun simctl spawn "$UDID" launchctl list | grep -q "$BUNDLE_ID"; then
  echo "the app is not running 10 s after launch"
  xcrun simctl spawn "$UDID" log show --last 2m --predicate 'process == "Lyftr" OR process == "SpringBoard"' > "$OUT/crash-log.txt" 2>&1 || true
  ls ~/Library/Logs/DiagnosticReports/ > "$OUT/diagnostic-reports.txt" 2>&1 || true
  cp ~/Library/Logs/DiagnosticReports/Lyftr* "$OUT/" 2>/dev/null || true
  shot app-dead
  exit 1
fi
echo "the app is up after 10 s"
shot 01-app

# From here on every step is best effort: a picture that could not be taken is reported, not fatal.
if command -v maestro >/dev/null 2>&1; then
  run_flow() { maestro --device "$UDID" test "$1" > "$OUT/maestro-$2.log" 2>&1 && echo "maestro $2 ok" || echo "maestro $2 FAILED"; }
  FLOWS="$(mktemp -d)"
  printf 'appId: %s\n---\n- pressKey: home\n' "$BUNDLE_ID" > "$FLOWS/home.yaml"
  printf 'appId: %s\n---\n- pressKey: lock\n' "$BUNDLE_ID" > "$FLOWS/lock.yaml"
  printf 'appId: %s\n---\n- longPressOn:\n    point: "50%%,3%%"\n' "$BUNDLE_ID" > "$FLOWS/island.yaml"

  run_flow "$FLOWS/home.yaml" home
  sleep 2
  shot 02-island-compact
  run_flow "$FLOWS/island.yaml" island
  sleep 1
  shot 03-island-expanded
  run_flow "$FLOWS/home.yaml" home2
  run_flow "$FLOWS/lock.yaml" lock
  sleep 2
  shot 04-locked-screen-off
  run_flow "$FLOWS/home.yaml" wake
  sleep 2
  shot 05-lock-screen
else
  echo "maestro is not installed: no lock screen picture"
  xcrun simctl launch "$UDID" com.apple.Preferences
  sleep 3
  shot 02-island-compact
fi

xcrun simctl spawn "$UDID" log show --last 5m --predicate 'process == "Lyftr" OR process == "WorkoutActivity" OR subsystem CONTAINS "activitykit" OR subsystem CONTAINS "ActivityKit"' 2>/dev/null | tail -n 400 > "$OUT/device-log.txt" || true
xcrun simctl shutdown "$UDID" || true
ls -la "$OUT"
