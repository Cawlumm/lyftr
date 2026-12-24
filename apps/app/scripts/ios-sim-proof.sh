#!/usr/bin/env bash
# Photographs the Live Activity in an iPhone simulator and presses its buttons on the locked
# screen. Run by .github/workflows/ios-sim.yml on a macOS runner, after the unsigned simulator
# build; never on a developer's machine. docs/guides/live-activity.md says what each picture proves.
#   ios-sim-proof.sh <path to Lyftr.app> <output folder>
set -uo pipefail

APP="$1"
OUT="$2"
BUNDLE_ID="local.lyftr.app"
DEVICE_NAME="${SIM_DEVICE:-iPhone 17 Pro}"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"

shot() { xcrun simctl io "$UDID" screenshot "$OUT/$1.png" >/dev/null 2>&1 && echo "shot $1" || echo "shot $1 FAILED"; }

# What the app and native hold right now, copied out of the simulator and summed up in one file.
state() {
  local data dir="$OUT/state-$1"
  data="$(xcrun simctl get_app_container "$UDID" "$BUNDLE_ID" data 2>/dev/null)" || { echo "state $1: no container"; return; }
  mkdir -p "$dir"
  cp -R "$data/Library/Application Support/WorkoutActivity" "$dir/native" 2>/dev/null || true
  cp -R "$data/Library/Application Support/$BUNDLE_ID/RCTAsyncLocalStorage_V1" "$dir/async-storage" 2>/dev/null || true
  python3 "$HERE/ios-sim-state.py" "$dir" | tee "$dir/summary.txt"
}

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
xcrun simctl ui "$UDID" appearance light || true
xcrun simctl install "$UDID" "$APP" || exit 1
xcrun simctl launch "$UDID" "$BUNDLE_ID" || exit 1

# Gate: the app must still be running ten seconds after launch.
sleep 10
if ! xcrun simctl spawn "$UDID" launchctl list | grep -q "$BUNDLE_ID"; then
  echo "the app is not running 10 s after launch"
  cp ~/Library/Logs/DiagnosticReports/Lyftr* "$OUT/" 2>/dev/null || true
  shot app-dead
  exit 1
fi
echo "the app is up after 10 s"
shot 01-app
state 01-started

# From here on every step is best effort: a picture that could not be taken is reported, not fatal.
if ! command -v maestro >/dev/null 2>&1; then
  echo "maestro is not installed: no lock screen, no presses"
  xcrun simctl launch "$UDID" com.apple.Preferences
  sleep 3
  shot 02-island-compact
  exit 0
fi

# One flow per stretch between two things only simctl can do: each start of Maestro costs minutes.
flow() {
  local name="$1"
  shift
  { printf 'appId: %s\n---\n' "$BUNDLE_ID"; printf '%s\n' "$@"; } > "$OUT/flow-$name.yaml"
  (cd "$OUT" && maestro --device "$UDID" test "flow-$name.yaml" > "maestro-$name.log" 2>&1) && echo "maestro $name ok" || echo "maestro $name FAILED (see maestro-$name.log)"
}
WAKE='- pressKey: home'
press() { printf -- '- tapOn:\n    text: "%s"\n    optional: true\n- waitForAnimationToEnd:\n    timeout: 3000\n' "$1"; }

# 1. Between sets, app alive behind the lock: island, then the lock screen and its buttons.
flow a-between-sets \
  '- pressKey: home' \
  '- takeScreenshot: 02-island-compact-between-sets' \
  '- longPressOn:' '    point: "50%,3%"' \
  '- takeScreenshot: 03-island-expanded-between-sets' \
  '- pressKey: home' \
  '- pressKey: lock' \
  "$WAKE" \
  '- takeScreenshot: 04-lock-first-time' \
  "$(press 'Allow')" \
  '- takeScreenshot: 05-lock-between-sets-light'
maestro --device "$UDID" hierarchy > "$OUT/lock-hierarchy.json" 2>"$OUT/lock-hierarchy.err" || true
flow b-press-done \
  "$WAKE" \
  "$(press 'Done')" \
  '- takeScreenshot: 06-lock-resting-after-done' \
  "$(press '\\+30 s')" \
  '- takeScreenshot: 07-lock-resting-after-more-rest'
state 02-pressed-app-alive

# 2. The same with the app's process gone: only native can answer the press.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" && echo "app terminated"
sleep 2
flow c-press-app-killed \
  "$WAKE" \
  '- takeScreenshot: 08-lock-app-killed-before-press' \
  "$(press 'Skip')" \
  '- takeScreenshot: 09-lock-app-killed-after-skip' \
  "$(press 'Done')" \
  '- takeScreenshot: 10-lock-app-killed-after-done'
xcrun simctl spawn "$UDID" launchctl list | grep "$BUNDLE_ID" > "$OUT/process-after-killed-press.txt" || echo "no app process after the press" > "$OUT/process-after-killed-press.txt"
state 03-pressed-app-killed

# 3. The app comes back: it must take the presses in, once, and native must forget them.
xcrun simctl launch "$UDID" "$BUNDLE_ID"
sleep 12
state 04-app-back
xcrun simctl terminate "$UDID" "$BUNDLE_ID"
xcrun simctl launch "$UDID" "$BUNDLE_ID"
sleep 12
state 05-app-restarted-again

# 4. Dark, and the island while resting. The app's own tick (a link only this proof build knows) starts a rest.
xcrun simctl ui "$UDID" appearance dark || true
xcrun simctl openurl "$UDID" "lyftr://activity-sample/tick" || true
sleep 4
flow d-dark \
  "$WAKE" \
  '- takeScreenshot: 11-lock-resting-dark' \
  '- swipe:' '    start: "50%,98%"' '    end: "50%,40%"' '    duration: 300' \
  '- pressKey: home' \
  '- takeScreenshot: 12-island-compact-resting' \
  '- longPressOn:' '    point: "50%,3%"' \
  '- takeScreenshot: 13-island-expanded-resting'
state 06-after-app-tick

# 5. Spanish: every word on the activity comes from the app's catalogue.
xcrun simctl terminate "$UDID" "$BUNDLE_ID"
xcrun simctl launch "$UDID" "$BUNDLE_ID" -AppleLanguages "(es)" -AppleLocale es_ES
sleep 12
flow e-spanish \
  '- pressKey: home' \
  '- pressKey: lock' \
  "$WAKE" \
  '- takeScreenshot: 14-lock-spanish'

xcrun simctl spawn "$UDID" log show --last 30m --predicate 'process == "Lyftr" OR process == "WorkoutActivity" OR eventMessage CONTAINS "LyftrWorkoutActivity"' 2>/dev/null | tail -n 600 > "$OUT/device-log.txt" || true
xcrun simctl shutdown "$UDID" || true
ls -la "$OUT"
