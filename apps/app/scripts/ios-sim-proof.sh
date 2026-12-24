#!/usr/bin/env bash
# Photographs the Live Activity in an iPhone simulator and presses its buttons on the locked
# screen. Run by .github/workflows/ios-sim.yml on a macOS runner, after the unsigned simulator
# build; never on a developer's machine. docs/guides/live-activity.md says what each picture proves.
#   ios-sim-proof.sh <path to Lyftr.app> <output folder>
set -uo pipefail

APP="$1"
OUT="$2"
HERE="$(cd "$(dirname "$0")" && pwd)"
# The one place the id is written is app.json; a new id must not need a change here.
BUNDLE_ID="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["expo"]["ios"]["bundleIdentifier"])' "$HERE/../app.json")"
DEVICE_NAME="${SIM_DEVICE:-iPhone 17 Pro}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"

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

# Gate: the app must still be running well over ten seconds after launch (it signs in meanwhile).
sleep 20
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
  touch "$OUT/.before-flow"
  (cd "$OUT" && maestro --device "$UDID" test --test-output-dir "$OUT/maestro-out" "flow-$name.yaml" > "maestro-$name.log" 2>&1) && echo "maestro $name ok" || { echo "maestro $name FAILED:"; tail -n 6 "$OUT/maestro-$name.log"; }
  # Maestro keeps its pictures in a folder of its own choosing and refuses any other path.
  find "$OUT/maestro-out" "$HOME/.maestro/tests" -name '[0-9][0-9]-*.png' -newer "$OUT/.before-flow" -exec cp {} "$OUT/" \; 2>/dev/null || true
}
# A picture from inside a flow; flow() copies it out afterwards.
pic() { printf -- '- takeScreenshot: %s\n' "$1"; }
# The lock screen, awake, whatever was showing: the side button twice would be the same.
LOCKED='- pressKey: lock
- pressKey: home'
PAUSE='- waitForAnimationToEnd:
    timeout: 1500'
# A link opened from outside makes the system ask "Open in ...?" first (run 51543398616 pictured
# the question, not the screen behind it).
OPEN='- runFlow:
    when:
      visible: "Open"
    commands:
      - tapOn: "Open"'

# Where the activity's buttons are now. A tap by text misses: inside the activity the system
# reports positions in the activity's own coordinates (ios-sim-locate.py).
locate() {
  maestro --device "$UDID" hierarchy > "$OUT/hierarchy-$1.json" 2> "$OUT/hierarchy-$1.err" || true
  python3 "$HERE/ios-sim-locate.py" "$OUT/hierarchy-$1.json" > "$OUT/buttons-$1.tsv" || true
  echo "buttons $1:"; cat "$OUT/buttons-$1.tsv"
}
# A tap on the button whose label starts with $2, where `locate $1` saw it. No such button: a
# line in the log and no tap, never a tap somewhere else.
press() {
  local at
  at="$(awk -F'\t' -v label="$2" 'index($1, label) == 1 { print $2 "," $3; exit }' "$OUT/buttons-$1.tsv" 2>/dev/null)"
  if [ -z "$at" ]; then echo "NO BUTTON '$2' in layout $1" | tee -a "$OUT/missing-buttons.txt" >&2; printf -- '- waitForAnimationToEnd:\n    timeout: 500\n'; return; fi
  printf -- '- tapOn:\n    point: "%s"\n%s\n' "$at" "$PAUSE"
}
running() { xcrun simctl spawn "$UDID" launchctl list | grep "$BUNDLE_ID" > "$OUT/process-$1.txt" || echo "no app process" > "$OUT/process-$1.txt"; echo "process $1: $(cat "$OUT/process-$1.txt")"; }

# 1. Between sets: the island, then the lock screen as it first comes.
flow a-between-sets \
  '- pressKey: home' \
  "$(pic 02-island-compact-between-sets)" \
  '- longPressOn:' '    point: "50%,3%"' \
  "$(pic 03-island-expanded-between-sets)" \
  '- pressKey: home' \
  "$LOCKED" \
  "$(pic 04-lock-first-time)" \
  '- tapOn:' '    text: "Always Allow"' '    optional: true' "$PAUSE" \
  '- tapOn:' '    text: "Allow"' '    optional: true' \
  "$PAUSE" \
  "$(pic 05-lock-between-sets)"
locate lifting

# 2. "Done" on the locked screen, the app alive behind it.
flow b-done "$LOCKED" "$(press lifting 'Done')" "$(pic 06-lock-after-done)"
state 02-done-app-alive
locate resting

# 3. More rest, then skip, the app still alive.
flow c-alive-rest "$LOCKED" \
  "$(press resting '+')" "$(pic 07-lock-alive-more-rest)" \
  "$(press resting 'Skip')" "$(pic 08-lock-alive-skipped)"
state 03-rest-presses-app-alive
locate lifting-with-undo

# 4. The app's process is gone: only native can answer. Done, more rest, skip.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" && echo "app terminated"
sleep 2
running before-killed-presses
flow d-killed "$LOCKED" "$(pic 09-lock-killed-before)" \
  "$(press lifting-with-undo 'Done')" "$(pic 10-lock-killed-done)" \
  "$(press resting '+')" "$(pic 11-lock-killed-more-rest)" \
  "$(press resting 'Skip')" "$(pic 12-lock-killed-skipped)"
running after-killed-presses
state 04-presses-app-killed

# 5. Killed again: a real double tap on "Done" (the second lands where "+15 s" comes up), then undo.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" && echo "app terminated"
sleep 2
at="$(awk -F'\t' 'index($1, "Done") == 1 { print $2 "," $3; exit }' "$OUT/buttons-lifting-with-undo.tsv" 2>/dev/null)"
flow e-killed-double-undo "$LOCKED" \
  '- doubleTapOn:' "    point: \"${at:-50%,70%}\"" "$PAUSE" "$(pic 13-lock-killed-double-tap)"
state 05-double-tap-app-killed
flow f-killed-undo "$LOCKED" "$(press resting 'Undo')" "$(pic 14-lock-killed-undone)"
running after-killed-undo
state 06-undo-app-killed

# 6. The app comes back: it must take the presses in, once, and native must forget them. And again.
xcrun simctl terminate "$UDID" "$BUNDLE_ID"
xcrun simctl launch "$UDID" "$BUNDLE_ID"
sleep 15
state 07-app-back
flow g-app '- pressKey: home' '- pressKey: home' '- launchApp:' '    stopApp: false' "$PAUSE" "$(pic 15-app-after)" \
  '- openLink: lyftr://workouts/active' "$PAUSE" "$OPEN" "$PAUSE" "$PAUSE" "$(pic 16-app-workout-screen)"
xcrun simctl terminate "$UDID" "$BUNDLE_ID"
xcrun simctl launch "$UDID" "$BUNDLE_ID"
sleep 15
state 08-app-restarted-again

# 7. The sheet: every state and hard case of the design, each a made-up workout the proof build
# brings up when its link is opened (src/lib/workoutActivitySample.ts). One flow an appearance.
card() {
  printf -- '- openLink: "lyftr://workouts/active?activity-sample=%s"\n%s\n%s\n%s\n%s\n' "$2" "$PAUSE" "$OPEN" "$PAUSE" "$LOCKED"
  pic "$1-$2-lock"
  # Home twice: off the lock screen, then out of the app, so the island shows.
  printf -- '- pressKey: home\n- pressKey: home\n'
  pic "$1-$2-compact"
  printf -- '- longPressOn:\n    point: "50%%,3%%"\n'
  pic "$1-$2-expanded"
  printf -- '- pressKey: home\n'
}
sheet() {
  local tag="$1" lines=""
  shift
  for name in "$@"; do lines="$lines$(card "$tag" "$name")"$'\n'; done
  flow "sheet-$tag" '- pressKey: home' '- pressKey: home' "$lines"
}
# "Rest is over" comes by itself, with nobody there to clear it: the rest runs out on the locked
# screen while the app is not running. Then the app is started again for the cards that follow.
rest_over() {
  flow "rest-over-$1" '- pressKey: home' '- pressKey: home' \
    '- openLink: "lyftr://workouts/active?activity-sample=rest-over"' "$PAUSE" "$OPEN" "$PAUSE" "$LOCKED" \
    '- killApp' \
    '- extendedWaitUntil:' '    visible: ".*Rest is over.*"' '    timeout: 60000' '    optional: true' \
    "$PAUSE" "$(pic "$1-rest-over-lock")" \
    '- pressKey: home' '- pressKey: home' "$(pic "$1-rest-over-compact")" \
    '- longPressOn:' '    point: "50%,3%"' "$(pic "$1-rest-over-expanded")" '- pressKey: home'
  xcrun simctl launch "$UDID" "$BUNDLE_ID"
  sleep 15
}
xcrun simctl ui "$UDID" appearance dark || true
sheet 20-dark lifting resting last-set rest-off all-done left-open long-name spanish spanish-resting bodyweight timed superset hour no-picture
rest_over 20-dark
xcrun simctl ui "$UDID" appearance light || true
sleep 5
sheet 30-light lb resting all-done
rest_over 30-light
xcrun simctl ui "$UDID" content_size accessibility-extra-extra-extra-large || true
sheet 40-largest-text lifting resting
xcrun simctl ui "$UDID" content_size large || true
state 09-after-sheet

xcrun simctl spawn "$UDID" log show --last 30m --predicate 'process == "Lyftr" OR process == "WorkoutActivity" OR eventMessage CONTAINS "LyftrWorkoutActivity"' 2>/dev/null | tail -n 600 > "$OUT/device-log.txt" || true
xcrun simctl shutdown "$UDID" || true
ls -la "$OUT"
