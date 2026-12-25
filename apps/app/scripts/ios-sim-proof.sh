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
# Three seconds, whatever the screen does: Maestro has no plain wait, so it looks for a thing
# that never comes.
WAIT3='- extendedWaitUntil:
    visible: "nothing-with-this-name"
    timeout: 3000
    optional: true'
# A link opened from outside makes the system ask "Open in ...?" first (run 51543398616 pictured
# the question, not the screen behind it).
OPEN='- runFlow:
    when:
      visible: "Open"
    commands:
      - tapOn: "Open"'

# A thing the proof needs that did not happen. The job goes on, so the pictures still come, and
# fails at the end: a green run means every button was found and every press counted.
fail() { echo "FAIL: $*" | tee -a "$OUT/failures.txt" >&2; }
# The state file $1 must hold the text $2.
expect() { grep -q -- "$2" "$OUT/state-$1/summary.txt" 2>/dev/null || fail "state $1: expected '$2' ($3)"; }
# The state file $1 must be there and must not hold the text $2.
refuse() {
  [ -s "$OUT/state-$1/summary.txt" ] || { fail "state $1: no summary ($3)"; return; }
  if grep -q -- "$2" "$OUT/state-$1/summary.txt"; then fail "state $1: must not hold '$2' ($3)"; fi
}

# Where the activity's buttons are now. A tap by text misses: inside the activity the system
# reports positions in the activity's own coordinates (ios-sim-locate.py).
locate() {
  maestro --device "$UDID" hierarchy > "$OUT/hierarchy-$1.json" 2> "$OUT/hierarchy-$1.err" || true
  python3 "$HERE/ios-sim-locate.py" "$OUT/hierarchy-$1.json" > "$OUT/buttons-$1.tsv" || true
  echo "buttons $1:"; cat "$OUT/buttons-$1.tsv"
}
# The point of the button with identifier $2 where `locate $1` saw it. If the system handed no
# identifier through, the button whose label matches $3; press-method.txt says which it was.
point() {
  local at
  at="$(awk -F'\t' -v key="id:$2" '$1 == key { print $2 "," $3; exit }' "$OUT/buttons-$1.tsv" 2>/dev/null)"
  if [ -n "$at" ]; then echo "$2 in $1: by identifier" >> "$OUT/press-method.txt"; echo "$at"; return; fi
  at="$(awk -F'\t' -v re="$3" '$1 ~ re { print $2 "," $3; exit }' "$OUT/buttons-$1.tsv" 2>/dev/null)"
  if [ -n "$at" ]; then echo "$2 in $1: by label /$3/, no identifier in the hierarchy" >> "$OUT/press-method.txt"; echo "$at"; fi
}
# A tap on that button. No such button: a failure and no tap, never a tap somewhere else.
press() {
  local at
  at="$(point "$@")"
  if [ -z "$at" ]; then fail "no button $2 in layout $1"; printf -- '- waitForAnimationToEnd:\n    timeout: 500\n'; return; fi
  printf -- '- tapOn:\n    point: "%s"\n%s\n' "$at" "$PAUSE"
}
DONE='^Set [0-9]+ done'
ADD='^[+]'
SKIP='^Skip'
UNDO='^Undo'
running() { xcrun simctl spawn "$UDID" launchctl list | grep "$BUNDLE_ID" > "$OUT/process-$1.txt" || echo "no app process" > "$OUT/process-$1.txt"; echo "process $1: $(cat "$OUT/process-$1.txt")"; }

# 1. Between sets: the island, then the lock screen as it first comes.
flow a-between-sets \
  '- pressKey: home' \
  "$(pic 02-island-compact-between-sets)" \
  '- longPressOn:' '    point: "50%,3%"' \
  "$(pic 03-island-expanded-between-sets)" \
  '- pressKey: home' \
  "$LOCKED" \
  "$(pic 04-lock-first-time)"
# The system asks once whether Live Activities may stay. Answered here, by position, so the
# pictures after it show the card alone; the card may move when the question goes, so the
# buttons are located afterwards.
# First "Allow"; if the system then offers "Always Allow", that too.
locate first
allow="$(python3 "$HERE/ios-sim-locate.py" "$OUT/hierarchy-first.json" --text 'Allow')"
if [ -n "$allow" ]; then
  echo "Allow at $allow" | tee "$OUT/allow.txt"
  flow a-allow "$LOCKED" '- tapOn:' "    point: \"$allow\"" "$PAUSE" "$(pic 05-lock-after-allow)"
else
  echo "no 'Allow' in the hierarchy: the system's question stays in the pictures" | tee "$OUT/allow.txt"
fi
locate lifting
allow="$(python3 "$HERE/ios-sim-locate.py" "$OUT/hierarchy-lifting.json" --text 'Always Allow')"
if [ -n "$allow" ]; then
  echo "Always Allow at $allow" | tee -a "$OUT/allow.txt"
  flow a-always-allow "$LOCKED" "$(pic 05-lock-always-allow-offered)" '- tapOn:' "    point: \"$allow\"" "$PAUSE" "$(pic 05-lock-after-always-allow)"
  locate lifting
else
  echo "no 'Always Allow' offered after it" | tee -a "$OUT/allow.txt"
fi

# 2. "Done" on the locked screen, the app alive behind it.
flow b-done "$LOCKED" "$(press lifting la-done "$DONE")" "$(pic 06-lock-after-done)"
state 02-done-app-alive
expect 02-done-app-alive 'sets done 1,' 'Done, app alive'
locate resting

# 3. More rest, then skip, the app still alive.
flow c-alive-rest "$LOCKED" \
  "$(press resting la-add "$ADD")" "$(pic 07-lock-alive-more-rest)" \
  "$(press resting la-skip "$SKIP")" "$(pic 08-lock-alive-skipped)"
state 03-rest-presses-app-alive
expect 03-rest-presses-app-alive 'rest_add' '+15 s, app alive'
expect 03-rest-presses-app-alive 'rest_skip' 'Skip, app alive'
expect 03-rest-presses-app-alive 'rest kept: None' 'Skip ends the rest'
locate lifting-with-undo

# 4. The app's process is gone: only native can answer. Done, more rest, skip.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" && echo "app terminated"
sleep 2
running before-killed-presses
flow d-killed "$LOCKED" "$(pic 09-lock-killed-before)" \
  "$(press lifting-with-undo la-done "$DONE")" "$(pic 10-lock-killed-done)" \
  "$(press resting la-add "$ADD")" "$(pic 11-lock-killed-more-rest)" \
  "$(press resting la-skip "$SKIP")" "$(pic 12-lock-killed-skipped)"
running after-killed-presses
state 04-presses-app-killed
expect 04-presses-app-killed 'sets done 2,' 'Done, app killed'
expect 04-presses-app-killed 'rest kept: None' 'Skip, app killed'

# 5. Killed again: a real double tap on "Done" (the second lands on a button of the rest), then undo.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" && echo "app terminated"
sleep 2
at="$(point lifting-with-undo la-done "$DONE")"
if [ -z "$at" ]; then
  fail "no button la-done for the double tap"
else
  flow e-killed-double-undo "$LOCKED" '- doubleTapOn:' "    point: \"$at\"" "$PAUSE" "$(pic 13-lock-killed-double-tap)"
fi
state 05-double-tap-app-killed
expect 05-double-tap-app-killed 'sets done 3,' 'double tap counts once'
flow f-killed-undo "$LOCKED" "$(press resting la-undo "$UNDO")" "$(pic 14-lock-killed-undone)"
running after-killed-undo
state 06-undo-app-killed
expect 06-undo-app-killed 'sets done 2,' 'Undo, app killed'

# 6. The app comes back: it must take the presses in, once, and native must forget them. And again.
xcrun simctl terminate "$UDID" "$BUNDLE_ID"
xcrun simctl launch "$UDID" "$BUNDLE_ID"
sleep 15
state 07-app-back
expect 07-app-back 'sets done 2,' 'nothing counted twice after a restart'
expect 07-app-back 'native: 0 line(s) in the log' 'native forgot what the app took in'
flow g-app '- pressKey: home' '- pressKey: home' '- launchApp:' '    stopApp: false' "$PAUSE" "$(pic 15-app-after)"
xcrun simctl terminate "$UDID" "$BUNDLE_ID"
xcrun simctl launch "$UDID" "$BUNDLE_ID"
sleep 15
state 08-app-restarted-again
expect 08-app-restarted-again 'sets done 2,' 'nothing counted twice after a second restart'

xcrun simctl ui "$UDID" appearance dark || true

# 6b. On a later card the system asks again ("Do you want to continue to allow Live Activities
# from Lyftr?") and offers "Always Allow". Run 51631125382 found no question on the first later
# card and then photographed it on every card of the sheet: so it is looked for more than once,
# each time on a fresh card after a moment's wait, and answered where it stands.
always_allow() {
  local tag="$1" fixture="$2" at
  flow "always-allow-$tag" '- pressKey: home' '- pressKey: home' \
    "- openLink: \"lyftr://workouts/active?activity-sample=$fixture\"" "$PAUSE" "$OPEN" "$PAUSE" "$LOCKED" "$WAIT3" "$(pic "17-lock-$tag")"
  locate "always-allow-$tag"
  at="$(python3 "$HERE/ios-sim-locate.py" "$OUT/hierarchy-always-allow-$tag.json" --text 'Always Allow')"
  if [ -n "$at" ]; then
    echo "Always Allow at $at ($tag)" | tee -a "$OUT/allow.txt"
    flow "always-allow-$tag-tap" "$LOCKED" '- tapOn:' "    point: \"$at\"" "$PAUSE" "$(pic "18-lock-after-always-allow-$tag")"
  else
    echo "no 'Always Allow' on the card ($tag)" | tee -a "$OUT/allow.txt"
  fi
}
always_allow second-card lifting

# 6c. The rest has run out, the app is stopped, nothing has redrawn the card: "+15 s" and "Skip"
# are still on it and must mean something. A 60 s rest, because the system does not redraw that
# one for about a minute after its end. All in one flow, since starting Maestro takes longer
# than that minute: open, lock, stop the app, wait until the rest is over (about 30 s have gone
# by then, so 40 s more), picture the card, press. The buttons are where a resting card was
# just seen; this runs before the app may alert, or the alert would push the card up.
# No set may be logged by any of it.
late_press() {
  local what="$1" at tap
  if [ "$what" = add ]; then at="$(point late-layout la-add "$ADD")"; tap='- tapOn:'; else at="$(point late-layout la-skip "$SKIP")"; tap='- doubleTapOn:'; fi
  if [ -z "$at" ]; then fail "late $what: no button on the resting card located for it"; return; fi
  flow "late-$what" '- pressKey: home' '- pressKey: home' \
    '- openLink: "lyftr://workouts/active?activity-sample=rest-60"' "$PAUSE" "$OPEN" "$PAUSE" "$LOCKED" \
    '- stopApp' \
    '- extendedWaitUntil:' '    visible: "nothing-with-this-name"' '    timeout: 40000' '    optional: true' \
    "$(pic "45-late-$what-before")" "$tap" "    point: \"$at\"" "$PAUSE" "$(pic "46-late-$what-after")"
  state "46-late-$what-pressed"
  expect "46-late-$what-pressed" 'sets done 3,' "late $what logs no set"
  # A set logged from the card would be a line in native's log, or a tick the app took in.
  refuse "46-late-$what-pressed" 'set_done' "late $what writes no tick"
  if [ "$what" = add ]; then
    expect "46-late-$what-pressed" 'rest_add' 'the late +15 s was written down'
    # Pressed before the end it would be a rest of 75 s; after it, one of 15 s from the press.
    expect "46-late-$what-pressed" 'duration_sec": \{0,1\}15[,}]' 'the late +15 s started a rest of 15 s'
  else
    expect "46-late-$what-pressed" 'rest_skip' 'the late skip was written down'
    expect "46-late-$what-pressed" 'rest null\|rest kept: None' 'the late skip ended the rest'
  fi
  xcrun simctl launch "$UDID" "$BUNDLE_ID"
  sleep 15
  state "47-late-$what-app-back"
  expect "47-late-$what-app-back" 'sets done 3,' "late $what: still no set after the app is back"
  refuse "47-late-$what-app-back" 'lbs' "late $what: the card is still in kilograms"
  expect "47-late-$what-app-back" 'native: 0 line(s) in the log' "late $what: the app took the press in"
  expect "47-late-$what-app-back" "actions taken in:.*rest_$what" "late $what: the app has the press among those it took in"
}
# Where the buttons of such a card are now: the card stands lower or higher with what else is on
# the lock screen, so it is looked at here and not taken from step 2.
flow late-layout '- pressKey: home' '- pressKey: home' \
  '- openLink: "lyftr://workouts/active?activity-sample=rest-300"' "$PAUSE" "$OPEN" "$PAUSE" "$LOCKED"
locate late-layout
late_press add
late_press skip

# 6a. The alert at the end of a rest. The app asks whether it may alert at the first rest that
# runs with the app in front; answered here. Then, with the app stopped, the card's buttons must
# move the alert and remove it. What the system holds is read back by the app into
# activity-alarm.json (ios-sim-state.py prints it beside the rest's end). An hour's rest: each
# start of Maestro takes a minute or two, and the rest must outlast five of them.
flow k-alarm-open '- pressKey: home' '- pressKey: home' \
  '- openLink: "lyftr://workouts/active?activity-sample=hour"' "$PAUSE" "$OPEN" "$PAUSE" "$WAIT3" "$(pic 19-app-asks-to-alert)" \
  '- runFlow:' '    when:' '      visible: "Allow"' '    commands:' '      - tapOn: "Allow"' "$WAIT3" "$(pic 19-app-after-answer)" "$LOCKED"
state 40-alarm-app-alive
expect 40-alarm-app-alive 'alarm: allowed True' 'the app may alert'
expect 40-alarm-app-alive 'alarm: set for the end of the rest' 'a rest in the app sets the alert'
xcrun simctl terminate "$UDID" "$BUNDLE_ID" && echo "app terminated"
locate alarm-resting
flow k-alarm-add "$LOCKED" "$(press alarm-resting la-add "$ADD")"
state 41-alarm-moved-app-killed
expect 41-alarm-moved-app-killed 'rest_add' '+15 s, app killed'
# The press started the app's process with nobody looking: the card stays in the workout's unit.
refuse 41-alarm-moved-app-killed 'lbs' 'a workout in kilograms stays in kilograms after a press with the app stopped'
expect 41-alarm-moved-app-killed 'alarm: set for the end of the rest' '+15 s moves the alert'
before="$(grep 'pending' "$OUT/state-40-alarm-app-alive/summary.txt" 2>/dev/null)"
after="$(grep 'pending' "$OUT/state-41-alarm-moved-app-killed/summary.txt" 2>/dev/null)"
[ -n "$after" ] && [ "$before" != "$after" ] || fail "the alert did not move with +15 s ($before / $after)"
locate alarm-moved
flow k-alarm-skip "$LOCKED" "$(press alarm-moved la-skip "$SKIP")" "$WAIT3"
state 42-alarm-skipped-app-killed
expect 42-alarm-skipped-app-killed 'alarm: none, and no rest runs' 'skip removes the alert'
locate alarm-lifting
flow k-alarm-done "$LOCKED" "$(press alarm-lifting la-done "$DONE")" "$WAIT3"
state 43-alarm-done-app-killed
expect 43-alarm-done-app-killed 'alarm: set for the end of the rest' 'a tick on the card sets the alert'
locate alarm-after-done
flow k-alarm-undo "$LOCKED" "$(press alarm-after-done la-undo "$UNDO")" "$WAIT3"
state 44-alarm-undone-app-killed
expect 44-alarm-undone-app-killed 'alarm: none, and no rest runs' 'undo removes the alert'

# 7. The end of a rest with nobody there: the screen locked, the app stopped, so nothing clears
# the rest and nothing redraws the card but the system. Pictured 5 s and 60 s after the end: the
# card must not stand on 0:00. The lock screen, the expanded island and the compact island each
# carry another clock (Ticking in WorkoutLiveActivity.swift), so one run compares them.
rest_end() {
  local name="rest-$1" snapshot ends now
  flow "$name-open" '- pressKey: home' '- pressKey: home' \
    "- openLink: \"lyftr://workouts/active?activity-sample=$name\"" "$PAUSE" "$OPEN" "$PAUSE" "$LOCKED"
  xcrun simctl terminate "$UDID" "$BUNDLE_ID" && echo "app terminated"
  state "50-$name-app-stopped"
  snapshot="$OUT/state-50-$name-app-stopped/native/activity-snapshot.json"
  ends="$(python3 -c 'import json,sys; print(int(((json.load(open(sys.argv[1])).get("rest") or {}).get("ends_at") or 0) // 1000))' "$snapshot" 2>/dev/null || echo 0)"
  now="$(date +%s)"
  if [ "${ends:-0}" -le "$now" ]; then
    fail "$name: no running rest when the app was stopped (ends $ends, now $now): its pictures prove nothing"
  else
    echo "$name: app stopped $((ends - now)) s before the end of the rest" | tee -a "$OUT/rest-end-timing.txt"
    sleep $((ends + 5 - now))
    shot "50-$name-lock-05s-after"
    echo "$name: lock pictured $(( $(date +%s) - ends )) s after the end" | tee -a "$OUT/rest-end-timing.txt"
    sleep $((ends + 60 - $(date +%s)))
    shot "50-$name-lock-60s-after"
    echo "$name: lock pictured $(( $(date +%s) - ends )) s after the end" | tee -a "$OUT/rest-end-timing.txt"
    flow "$name-island" '- pressKey: home' '- pressKey: home' "$PAUSE" "$(pic "51-$name-compact-after")" \
      "$WAIT3" "$(pic "51-$name-compact-after-3s")" \
      '- longPressOn:' '    point: "50%,3%"' "$(pic "51-$name-expanded-after")" '- pressKey: home' \
      "$LOCKED" "$(pic "51-$name-lock-later")"
    echo "$name: islands pictured by $(( $(date +%s) - ends )) s after the end" | tee -a "$OUT/rest-end-timing.txt"
  fi
  xcrun simctl launch "$UDID" "$BUNDLE_ID"
  sleep 15
}
rest_end 60
rest_end 90
rest_end 180

# 8. The sheet: every state and hard case of the design, each a made-up workout the proof build
# brings up when its link is opened (src/lib/workoutActivitySample.ts). One flow an appearance.
card() {
  printf -- '- openLink: "lyftr://workouts/active?activity-sample=%s"\n%s\n%s\n%s\n%s\n' "$2" "$PAUSE" "$OPEN" "$PAUSE" "$LOCKED"
  pic "$1-$2-lock"
  # Home twice: off the lock screen, then out of the app, so the island shows; and a moment for
  # the island to take its width.
  printf -- '- pressKey: home\n- pressKey: home\n%s\n' "$PAUSE"
  pic "$1-$2-compact"
  # And once more three seconds on: a cut seen only in the first is the island still changing.
  printf -- '%s\n' "$WAIT3"
  pic "$1-$2-compact-3s"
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
always_allow before-sheet all-done
sheet 20-dark lifting resting last-set rest-off all-done left-open long-name spanish spanish-resting bodyweight timed superset hour no-picture

# The exercise's own figure in place of the gear drawing: a placeholder here, the extension holds
# no real one in this build. Then the moving demo (the job's build has its switch on): a film of
# the lock screen and eight pictures half a second apart. The simulator can show that the poses
# take turns; whether a phone's lock screen and Always-On do is for the iPhone.
sheet 60-figure figure figure-resting
flow figure-lock '- pressKey: home' '- pressKey: home' \
  '- openLink: "lyftr://workouts/active?activity-sample=figure"' "$PAUSE" "$OPEN" "$PAUSE" "$LOCKED" "$PAUSE"
xcrun simctl io "$UDID" recordVideo --codec h264 --force "$OUT/61-figure-moving.mp4" > "$OUT/record.log" 2>&1 &
REC=$!
sleep 1
for i in 1 2 3 4 5 6 7 8; do shot "61-figure-frame-$i"; sleep 0.5; done
kill -INT "$REC" 2>/dev/null; wait "$REC" 2>/dev/null || true
{ echo "different pictures among the eight frames: $(for i in 1 2 3 4 5 6 7 8; do md5 -q "$OUT/61-figure-frame-$i.png" 2>/dev/null; done | sort -u | wc -l | tr -d ' ')"; } | tee "$OUT/figure-frames.txt"
# What the extension weighs and holds while it draws.
{
  echo "extension on disk:"; du -sk "$APP"/PlugIns/*.appex; ls -la "$APP"/PlugIns/*.appex | awk '{ print $5, $9 }' | sort -n | tail -n 12
  for pid in $(pgrep -f 'WorkoutActivity.appex' || true); do echo "process $pid:"; footprint "$pid" 2>&1 | grep -iE 'phys_footprint|Footprint|TOTAL' | head -n 6; done
} > "$OUT/extension-size.txt" 2>&1 || true
cat "$OUT/extension-size.txt"
xcrun simctl ui "$UDID" appearance light || true
sleep 5
sheet 30-light lb resting
xcrun simctl ui "$UDID" content_size accessibility-extra-extra-extra-large || true
sheet 40-largest-text lifting resting
xcrun simctl ui "$UDID" content_size large || true
state 09-after-sheet

# 8. The line that drains with the rest. This build was made without it (see the workflow); here
# the switch is turned on in the built app, which is signed again to run locally and installed
# over the old one. Then one 300 s rest on the locked screen, the app stopped, pictured four times
# without Maestro: at once, 60 s on, 5 s after the end and 60 s after it. The line must be shorter
# in the second and empty in the third, with nothing redrawing the card.
xcrun simctl terminate "$UDID" "$BUNDLE_ID" || true
if /usr/libexec/PlistBuddy -c 'Set :LyftrActivityRestLine true' "$APP/Info.plist" \
  && codesign --force --sign - --preserve-metadata=entitlements "$APP" \
  && xcrun simctl install "$UDID" "$APP"; then
  xcrun simctl launch "$UDID" "$BUNDLE_ID"
  sleep 15
  flow rest-line-open '- pressKey: home' '- pressKey: home' \
    '- openLink: "lyftr://workouts/active?activity-sample=rest-300"' "$PAUSE" "$OPEN" "$PAUSE" "$LOCKED"
  xcrun simctl terminate "$UDID" "$BUNDLE_ID" && echo "app terminated"
  state 70-rest-line-app-stopped
  ends="$(python3 -c 'import json,sys; print(int(((json.load(open(sys.argv[1])).get("rest") or {}).get("ends_at") or 0) // 1000))' "$OUT/state-70-rest-line-app-stopped/native/activity-snapshot.json" 2>/dev/null || echo 0)"
  now="$(date +%s)"
  if [ "${ends:-0}" -le $((now + 70)) ]; then
    fail "rest line: too little of the rest left to picture it twice (ends $ends, now $now)"
  else
    shot 70-rest-line-1-first
    echo "rest line: first picture $((ends - $(date +%s))) s before the end" | tee -a "$OUT/rest-end-timing.txt"
    sleep 60
    shot 70-rest-line-2-later
    echo "rest line: second picture $((ends - $(date +%s))) s before the end" | tee -a "$OUT/rest-end-timing.txt"
    sleep $((ends + 5 - $(date +%s)))
    shot 70-rest-line-3-after-end
    echo "rest line: third picture $(( $(date +%s) - ends )) s after the end" | tee -a "$OUT/rest-end-timing.txt"
    sleep $((ends + 60 - $(date +%s)))
    shot 70-rest-line-4-a-minute-after
  fi
else
  fail "rest line: the switch could not be turned on in the built app"
fi

# Every press as the app's process saw it (WorkoutActivityRemote.press writes two lines a press).
xcrun simctl spawn "$UDID" log show --last 170m --predicate 'eventMessage CONTAINS "LyftrPress"' 2>/dev/null | cut -c1-300 > "$OUT/press-log.txt" || true
xcrun simctl spawn "$UDID" log show --last 30m --predicate 'process == "Lyftr" OR process == "WorkoutActivity" OR eventMessage CONTAINS "LyftrWorkoutActivity"' 2>/dev/null | tail -n 600 > "$OUT/device-log.txt" || true
xcrun simctl shutdown "$UDID" || true
ls -la "$OUT"
if [ -s "$OUT/failures.txt" ]; then
  echo "THE PROOF FAILED:"
  cat "$OUT/failures.txt"
  exit 1
fi
