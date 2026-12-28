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

# Whether the text $2 is on the screen `locate $1` looked at.
has_text() { [ -n "$(python3 "$HERE/ios-sim-locate.py" "$OUT/hierarchy-$1.json" --text "$2")" ]; }
# Whether `locate $1` got a screen at all: a look that failed must not read as "the text is gone".
was_read() { python3 -c 'import json, sys; d = json.load(open(sys.argv[1])); sys.exit(0 if d else 1)' "$OUT/hierarchy-$1.json" 2>/dev/null; }
# A button in a sheet, pressed and watched. $1 names the step, $2 is the button's text, $3 the
# picture after the tap. First a tap at the place the screen reader's tree gives for it; if the
# button is still there three seconds later, a tap by its text. sheet-taps.txt says which one
# worked. A button that goes means the press arrived (each of these closes its sheet). Run
# 52070647432 left this open: a tap on "Turn on" at its place did nothing, and one run could not
# tell a missed tap from sheets that take no touch. SHEET_SEEN names the last look at the screen.
sheet_tap() {
  local tag="$1" text="$2" picture="$3" at
  locate "$tag"
  SHEET_SEEN="$tag"
  at="$(python3 "$HERE/ios-sim-locate.py" "$OUT/hierarchy-$tag.json" --text "$text")"
  if [ -z "$at" ]; then
    echo "$tag: '$text' is not in the accessibility hierarchy" | tee -a "$OUT/sheet-taps.txt"
    fail "sheet $tag: '$text' is not in the accessibility hierarchy: the sheet is not open, or a screen reader cannot reach its button"
    return 1
  fi
  flow "$tag-point" '- tapOn:' "    point: \"$at\"" "$WAIT3" "$(pic "$picture")"
  locate "$tag-after-point"
  SHEET_SEEN="$tag-after-point"
  if ! was_read "$tag-after-point"; then
    echo "$tag: the screen after the tap at $at could not be read" | tee -a "$OUT/sheet-taps.txt"
    fail "sheet $tag: the screen after the tap could not be read, so whether '$text' took the press is not known"
    return 1
  fi
  if ! has_text "$tag-after-point" "$text"; then
    echo "$tag: '$text' at $at: the tap at its place worked" | tee -a "$OUT/sheet-taps.txt"
    return 0
  fi
  flow "$tag-text" "- tapOn: \"$text\"" "$WAIT3" "$(pic "$picture-by-text")"
  locate "$tag-after-text"
  SHEET_SEEN="$tag-after-text"
  if ! was_read "$tag-after-text"; then
    echo "$tag: the tap at $at did nothing; the screen after the tap by text could not be read" | tee -a "$OUT/sheet-taps.txt"
    fail "sheet $tag: the screen after the tap by text could not be read"
    return 1
  fi
  if ! has_text "$tag-after-text" "$text"; then
    echo "$tag: '$text' at $at: the tap at its place did nothing, the tap by text worked" | tee -a "$OUT/sheet-taps.txt"
    return 0
  fi
  echo "$tag: '$text' at $at: neither the tap at its place nor the tap by text did anything" | tee -a "$OUT/sheet-taps.txt"
  fail "sheet $tag: '$text' answers neither a tap at its place nor a tap by its text"
  return 1
}

# The app signs in to the demo server once, when it starts. On a slow runner that request took
# 15 s and the app gave up (run 52124970440, the half that never starts the app again): it then
# stood on the welcome page and no sheet could be opened. So before anything is pressed the app
# is started again until it is signed in.
for start in 1 2 3; do
  grep -q '"signedIn":true' "$OUT/state-01-started/summary.txt" 2>/dev/null && break
  echo "not signed in after start $start: starting the app again"
  xcrun simctl terminate "$UDID" "$BUNDLE_ID" || true
  xcrun simctl launch "$UDID" "$BUNDLE_ID" || true
  sleep 30
  state 01-started
done
grep -q '"signedIn":true' "$OUT/state-01-started/summary.txt" 2>/dev/null || fail "the app is not signed in to the demo server: the steps in the app cannot work"

# PROOF_PART=presses or rests runs one half; without it everything runs. Both halves answer the
# system's questions first, because each starts on a fresh simulator.
part() { [ -z "${PROOF_PART:-}" ] || [ "$PROOF_PART" = "$1" ]; }

# 0. A sheet that has nothing to do with alerts, before anything else: "Finish" on the workout
# the app started with asks in a sheet, and "Go on training" closes it and changes nothing.
# The system asks "Open in Lyftr?" at the first link. In run 52088937001 the one tap on "Open"
# was reported done and the question stood for minutes, so it is answered twice here. On a slow
# runner the link reached the app 26 s after the answer, after "Finish" had been given up on
# (run 52175861682): the workout screen is waited for before anything on it is pressed.
if part presses; then
flow sheet-finish-open '- openLink: "lyftr://workouts/active"' "$PAUSE" "$OPEN" "$WAIT3" "$OPEN" \
  '- extendedWaitUntil:' '    visible: "Finish"' '    timeout: 120000' "$PAUSE" '- tapOn: "Finish"' "$WAIT3" "$(pic 00-sheet-finish)"
sheet_tap sheet-finish 'Go on training' 00-sheet-finish-after-tap
has_text "$SHEET_SEEN" 'Finish' || fail "sheet sheet-finish: the workout screen is not there after the sheet"
state 00-after-sheet
# The sheet's other button would throw the workout away; every later step counts on it.
expect 00-after-sheet 'sets done 0,' 'the sheet changed nothing'

fi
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

if part presses; then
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

fi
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
if part presses; then
always_allow second-card lifting

fi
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
if part presses; then
flow late-layout '- pressKey: home' '- pressKey: home' \
  '- openLink: "lyftr://workouts/active?activity-sample=rest-300"' "$PAUSE" "$OPEN" "$PAUSE" "$WAIT3" "$LOCKED"
locate late-layout
late_press add
late_press skip

fi
# 6a. The alert at the end of a rest. At the first rest that runs with the app in front the app
# offers it ("Feel a buzz when your rest is over": Turn on / Not now); only "Turn on" brings the
# system's question, answered here. Then, with the app stopped, the card's buttons must move the
# alert and remove it. The alert is the title alone and plays the silent sound file. What the system holds is read back by the app into
# activity-alarm.json (ios-sim-state.py prints it beside the rest's end). An hour's rest: each
# start of Maestro takes a minute or two, and the rest must outlast five of them.
# In the half that skips step 0 this is the first link, so the system's "Open in Lyftr?" is
# answered twice here too.
flow k-alarm-open '- pressKey: home' '- pressKey: home' \
  '- openLink: "lyftr://workouts/active?activity-sample=hour-offer"' "$PAUSE" "$OPEN" "$PAUSE" "$WAIT3" "$OPEN" "$PAUSE" "$(pic 19-app-offers-buzz)"
# "Turn on" is pressed as any sheet button is (sheet_tap): looked up by its text in what the
# screen tells a screen reader, tapped at that place, then by text if it is still there. In run
# 52040486310 it was not in that tree at all: the sheet's own frame was one accessibility
# element and hid everything inside it (SheetFrame.tsx).
sheet_tap offer 'Turn on' 19-app-asks-to-alert
cp "$OUT/hierarchy-$SHEET_SEEN.json" "$OUT/hierarchy-asks.json" 2>/dev/null || true
allow="$(python3 "$HERE/ios-sim-locate.py" "$OUT/hierarchy-asks.json" --text 'Allow')"
if [ -n "$allow" ]; then
  # A tap the driver reports as done can miss the system's question (run 52139218316: "Allow" was
  # tapped at its place and the question still stood). So it is looked for again and tapped again
  # while it stands, and the record says how many taps it took.
  for try in 1 2 3; do
    echo "Allow (alerts) at $allow, tap $try" | tee -a "$OUT/allow.txt"
    flow "k-alarm-allow-$try" '- tapOn:' "    point: \"$allow\"" "$WAIT3" "$(pic 19-app-after-answer)"
    maestro --device "$UDID" hierarchy > "$OUT/hierarchy-answered.json" 2> "$OUT/hierarchy-answered.err" || true
    was_read answered || break
    allow="$(python3 "$HERE/ios-sim-locate.py" "$OUT/hierarchy-answered.json" --text 'Allow')"
    [ -n "$allow" ] || break
    echo "the question still stands after tap $try" | tee -a "$OUT/allow.txt"
  done
  flow k-alarm-allow "$LOCKED"
else
  echo "no 'Allow' after Turn on: tried by text" | tee -a "$OUT/allow.txt"
  flow k-alarm-allow '- runFlow:' '    when:' '      visible: "Allow"' '    commands:' '      - tapOn: "Allow"' "$WAIT3" "$(pic 19-app-after-answer)" "$LOCKED"
fi
state 40-alarm-app-alive
expect 40-alarm-app-alive 'alarm: allowed True' 'the app may alert'
expect 40-alarm-app-alive "sound lyftr-rest-silent.wav, words \['Rest over'\]" 'the alert is the title alone, with the silent sound'
expect 40-alarm-app-alive 'alarm: set for the end of the rest' 'a rest in the app sets the alert'
if part presses; then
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

# The person's choice. "With sound": the same alert with the phone's sound. "Off": none,
# and the one that was waiting goes at once. The choice rides in the snapshot (rest_alert).
xcrun simctl launch "$UDID" "$BUNDLE_ID"
sleep 10
flow k-alarm-sound '- pressKey: home' '- pressKey: home' \
  '- openLink: "lyftr://workouts/active?activity-sample=hour-sound"' "$PAUSE" "$OPEN" "$PAUSE" "$WAIT3" "$LOCKED"
state 48-alarm-with-sound
expect 48-alarm-with-sound 'alarm: set for the end of the rest' 'vibrate and sound: an alert is set'
expect 48-alarm-with-sound 'sound default,' 'vibrate and sound: the phone'"'"'s own sound'
flow k-alarm-off '- pressKey: home' '- pressKey: home' \
  '- openLink: "lyftr://workouts/active?activity-sample=hour-off"' "$PAUSE" "$OPEN" "$PAUSE" "$WAIT3" "$LOCKED"
state 49-alarm-off
expect 49-alarm-off 'alarm: none, switched off while a rest runs' 'off: no alert although a rest runs'

fi
# The app in front when a rest ends: its own haptic and no banner, on the workout and on another
# screen of the app. Pictured without Maestro from a second before the end to five after it: a
# banner stays up about that long, so it would be in one of them.
front() {
  local snapshot ends now
  flow "m-front-$1" '- pressKey: home' '- pressKey: home' \
    '- openLink: "lyftr://workouts/active?activity-sample=rest-180"' "$PAUSE" "$OPEN" "$PAUSE" "${2:-$PAUSE}" "$OPEN" "$PAUSE"
  state "52-front-$1"
  expect "52-front-$1" 'rest_alert vibrate' "app in front ($1): the choice is in the snapshot"
  expect "52-front-$1" 'alarm: set for the end of the rest' "app in front ($1): the alert is set all the same"
  snapshot="$OUT/state-52-front-$1/native/activity-snapshot.json"
  ends="$(python3 -c 'import json,sys; print(int(((json.load(open(sys.argv[1])).get("rest") or {}).get("ends_at") or 0) // 1000))' "$snapshot" 2>/dev/null || echo 0)"
  now="$(date +%s)"
  if [ "${ends:-0}" -le $((now + 2)) ]; then
    fail "front $1: the rest was over before it could be pictured (ends $ends, now $now)"
    return
  fi
  sleep $((ends - 1 - now))
  for at in before 1s 3s 5s; do
    shot "52-front-$1-$at"
    echo "front $1: pictured $(( $(date +%s) - ends )) s from the end" | tee -a "$OUT/rest-end-timing.txt"
    sleep 1.4
  done
}
if part presses; then
front workout ''
front settings '- openLink: "lyftr://settings"'
fi
setting_pic() {
  flow "m-setting-$1" '- pressKey: home' '- pressKey: home' '- openLink: "lyftr://settings"' "$PAUSE" "$OPEN" "$PAUSE" \
    '- scrollUntilVisible:' '    element: "When a rest ends"' '    direction: DOWN' '    centerElement: true' "$PAUSE" "$(pic "53-setting-$1")"
}
if part presses; then
setting_pic dark

fi
# 7. The end of a rest with nobody there: the screen locked, the app stopped, so nothing clears
# the rest and nothing redraws the card but the system. Pictured 5 s and 60 s after the end: the
# card must not stand on 0:00. The lock screen, the expanded island and the compact island each
# carry another clock (Ticking in WorkoutLiveActivity.swift), so one run compares them.
rest_end() {
  local name="rest-$1" snapshot ends now seen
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
    # The alert leaves the screen when it is answered. After a 180 s rest by a press on the card,
    # the app still stopped: "+15 s", which on the "Rest over" card stands where it stood before
    # and starts a rest of 15 s, and must log no set. After the others by opening the app.
    if [ "$1" = 180 ]; then
      locate "$name-over"
      [ -n "$(point "$name-over" la-done "$DONE")" ] || fail "$name: no 'Set n done' on the Rest over card"
      # That the alert is on the screen before the press is for the picture to show
      # (54-…-before-press): the record cannot say it, the app was stopped when it came. The
      # words are counted in what the screen holds and written down; how many times the card
      # alone says them there is not known, so the count fails nothing.
      seen="$(grep -o 'Rest over' "$OUT/hierarchy-$name-over.json" 2>/dev/null | wc -l | tr -d ' ')"
      echo "$name: 'Rest over' stands $seen time(s) on the lock screen before the press" | tee -a "$OUT/rest-end-timing.txt"
      flow "$name-card-press" "$LOCKED" "$(pic "54-$name-alert-before-press")" "$(press "$name-over" la-add "$ADD")" "$WAIT3" "$(pic "54-$name-alert-after-press")"
      state "54-$name-card-pressed"
      expect "54-$name-card-pressed" ', 0 delivered' 'a press on the card takes the alert off the screen'
      expect "54-$name-card-pressed" 'rest_add' '+15 s on the Rest over card was written down'
      expect "54-$name-card-pressed" 'sets done 3,' '+15 s on the Rest over card logs no set'
      refuse "54-$name-card-pressed" 'set_done' '+15 s on the Rest over card writes no tick'
    fi
  fi
  xcrun simctl launch "$UDID" "$BUNDLE_ID"
  sleep 15
  if [ "$1" != 180 ]; then
    state "55-$name-app-opened"
    expect "55-$name-app-opened" ', 0 delivered' 'opening the app takes the alert off the screen'
    flow "$name-after-open" "$LOCKED" "$(pic "55-$name-lock-after-opening-the-app")"
  fi
}
# Rests long enough to outlast the start of Maestro that opens them: one of 60 s was over before
# the app could be stopped (run 52040486310), one of 90 s had 20 s left.
if part rests; then
rest_end 180
rest_end 300
fi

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
if part rests; then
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
setting_pic light
xcrun simctl ui "$UDID" content_size accessibility-extra-extra-extra-large || true
sheet 40-largest-text lifting resting
xcrun simctl ui "$UDID" content_size large || true
fi
state 09-after-sheet

# Every press as the app's process saw it (WorkoutActivityRemote.press writes two lines a press).
xcrun simctl spawn "$UDID" log show --last 170m --predicate 'eventMessage CONTAINS "LyftrPress"' 2>/dev/null | cut -c1-300 > "$OUT/press-log.txt" || true
# Why and when the app's process ended, as the system tells it: a kill for memory, a watchdog, a crash.
xcrun simctl spawn "$UDID" log show --last 170m --predicate '(process == "runningboardd" OR process == "SpringBoard" OR process == "ReportCrash" OR process == "launchd_sim") AND (eventMessage CONTAINS[c] "terminat" OR eventMessage CONTAINS[c] "exited" OR eventMessage CONTAINS[c] "jetsam" OR eventMessage CONTAINS[c] "crash" OR eventMessage CONTAINS "8badf00d") AND eventMessage CONTAINS "'"$BUNDLE_ID"'"' 2>/dev/null | cut -c1-400 | tail -n 400 > "$OUT/process-ends.txt" || true
xcrun simctl spawn "$UDID" log show --last 30m --predicate 'process == "Lyftr" OR process == "WorkoutActivity" OR eventMessage CONTAINS "LyftrWorkoutActivity"' 2>/dev/null | tail -n 600 > "$OUT/device-log.txt" || true
xcrun simctl shutdown "$UDID" || true
ls -la "$OUT"
if [ -s "$OUT/failures.txt" ]; then
  echo "THE PROOF FAILED:"
  cat "$OUT/failures.txt"
  exit 1
fi
