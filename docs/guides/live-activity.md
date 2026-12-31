# Live Activity (iOS)

**The rule: native only writes a press down and redraws; JavaScript alone changes the workout.**

The running workout shows on the iPhone's lock screen and in the Dynamic Island, with buttons: set
done, undo, more rest, skip rest. A button may be pressed while the app's JavaScript is not running (the
phone is locked, the app was closed), so the button's own code cannot be allowed to change the
workout, and the workout cannot be allowed to miss the press.

## The protocol

1. **JavaScript publishes a snapshot** whenever the workout changes: the set in front, the next
   eight, the rest that is on, and every word already in the person's language, unit and notation
   (`projectSnapshot`, `snapshotFormat` in `packages/shared/src/utils/activitySnapshot.ts`). Native
   formats nothing and knows nothing about supersets, units or settings.
2. **A press appends one line to a log**, then patches the snapshot (next set in front, rest
   started, moved or cleared) and redraws the activity. All natively, in the app's process, which
   the system starts for the purpose if it has to. `ActivityStore.swift` is the whole of it.
3. **The id of an action is made from what was drawn**: `<session>:<seq>:<kind>`, where `seq` goes
   up with every redraw and is carried by the button. One drawn button gives one action, however
   often it is pressed or delivered. The rest a press starts is named `<action id>:rest`, so both
   sides give it the same name without talking.
4. **JavaScript takes the log in** when the app starts, comes to the front, or hears native's event:
   `applyRemoteActions`, a pure reducer that finds a set by its lasting `uid` (never by position),
   skips an id it has seen (`applied_actions` in the session) and never un-ticks. The store's
   `absorbRemote` resolves only when the session and the rest are written to storage.
5. **Only then does it publish again**, with the highest `seq` it has taken in (`remote_seq`).
   Native forgets the lines up to there and applies any later line on top of the new snapshot, so a
   press that raced the publish is neither lost nor undone on screen.
   A publish that changes nothing keeps the card's `seq`: a press wakes the app, JavaScript may
   tell its picture before the press is handed in, and with a new number that press would be for
   a card that no longer counts. Two cases keep the number: the picture already held, told
   again, and the same picture without a rest that has run out (an app that starts with no
   rest to bring back, for one whose stopwatch runs; the card still shows "Rest over" with
   "+15 s" on it). Since the app brings a rest that ran out back as over, under its own name
   (`hydrate` in `workoutSession.ts`), its first picture usually holds that rest already. The second holds
   only for the first picture a process tells, so an app that is alive and ends the rest itself
   gets its card without the rest. Then the held picture stands, rest included, until something
   else changes; opening the app after a rest ran out therefore leaves "Rest over" on the card
   until the next change.
   A publish that answers presses (it acknowledges lines) also keeps the number while the buttons
   act on what they acted on: the same set in front, the same rest, the same tick to undo. It is
   never field for field what native drew (`rev`, the stale sentence), and iOS may suspend the
   app before JavaScript has told it, so it arrives with the next press.
   Known gap: the first picture of a start can differ in more than the rest, when it is told
   before the unit, the person's default rest or the language are read (`can_log` of a set with
   a weight and no target, `rest_after_sec`, every text). The number then goes up and that one
   press does nothing. Likewise when an earlier press was never taken in and changes
   `sets_done` at this start.

`createActivitySync` (`packages/shared/src/utils/activitySync.ts`) is the one path for steps 1, 4
and 5; `apps/app/src/lib/workoutActivity.ts` only says when to run it. Do not publish from anywhere
else, and never publish without taking the log in first.

The snapshot and the sync are for the phone only, so they are not in the package's index: import
them from `@lyftr/shared/src/activity`, and only from a file that has a `.web.ts` twin. The web
export carries the reducer (the session store uses it) and nothing else of this.

**Undo** takes back the latest tick, and only that one: the action names the tick (`log_id`), and
both sides drop it when another tick or a removed set has come since. One step back, not two: the
set an undo put back stays in front (`front_uid` in the session) until the next tick, and while it
is there no earlier tick is offered. The order of the sets behind must not depend on whether a rest
is on, because native keeps the order it was given through a tick and an undo (`projectSnapshot`).

A press within half a second after an accepted "done", "skip" or "undo" is dropped
(`ActivityStore.settleMs`): the buttons change under the finger with the redraw, and that second
press was not meant. The half second counts from when the new card was handed to the system.
"+15 s" leaves the buttons where they are and does not start it; a second "+15 s" counts once the
card has been redrawn (the old button is refused, never counted twice).

"Done" is drawn only where `can_log` is true: where a tick made without looking would be a set the
finished workout keeps (`canLogBlind`). It logs the planned numbers.

What the session store had to learn for this, and must keep: every set has a `uid` from the moment
the workout starts (`ensureSetUids`; old saved sessions get them on read); the rest is kept under
`lyftr_rest` as the instant it ends and the set it follows, so it survives a restart; the rest
after a set is one rule, `restAfterSet`, for a tick in the app and a press outside it.

## What the card shows

The design is "plates on the bar": the exercise's bar with a plate for each finished set, one
large number beside it (the weight while lifting, the countdown while resting), the buttons under
it. `WorkoutLiveActivity.swift` holds it in four places, so the look can change without the rest:
`Card` decides what is shown in which state, `Size` holds every size, `Ink` every colour (the
values of `packages/shared/src/theme`), `Lettering` the fonts.

- Every target carries a `face`: the number in parts (`big`, `unit`, `small`), the lines, the
  button's words, the bar as one letter a set (`marks`), and the name of a drawing (`picture`).
  `snapshotFormat` makes it; no rule reads it. Native puts together one thing only: a time
  of day where a label says `{t}` (the end of the rest, which +15 s moves without JavaScript, and
  the moment of the last set).
- **Never a clock standing at 0:00.** The update that starts a rest sets the activity's stale date
  to the rest's end; a rest in the state with its end behind, or a stale card, is drawn as "Rest
  over" with no clock. Otherwise the stale date is `stale_at`: half an hour after the last set
  done. A card stale with no rest says `stale_label` ("No set since 14:05"), a clock time that
  stays true for hours, and its button turns quiet.
- **Drawings.** `picture` is a name; the extension draws `gear-<name>.png` if it holds that file
  and nothing otherwise, so drawings can be added without a change to code. Only the gear
  drawings of `apps/app/assets/objects/` are bundled (loose files in the target folder, exported
  at 132 px), and the plates of `assets/gym/`. No App Group, nothing loaded from the network.
- **Fonts.** Outfit and Plus Jakarta Sans are bundled with the extension (`UIAppFonts` in its
  `Info.plist`); a face that did not register falls back to the rounded system face. Sizes are
  fixed, and Dynamic Type is answered by layout: at the accessibility sizes the bar row and the
  drawing give way to larger words. The card may not grow past the 160 pt the system allows.
- Dimmed (Always-On) and on a tinted lock screen: flat plates, no drawing, no background of ours,
  buttons as outlines. Reduce Motion: no numeric transitions.
- VoiceOver reads each card as one sentence (`Card.speech`), then the buttons; the bar is hidden.
- Settings shows one row, "Lock screen timer is off", only on an iPhone build with the native half
  where Live Activities are switched off for the app (`LockScreenTimerRow`).

## Where the pieces are

| Piece | Where | Compiled into |
|---|---|---|
| The pictures (SwiftUI) | `apps/app/targets/workout-activity/` | the widget extension |
| The buttons' intents | `apps/app/targets/workout-activity/_shared/` | the extension and the app |
| Log, snapshot, press rule | `apps/app/modules/workout-activity/ios/ActivityStore.swift`, `SnapshotPatch.swift`, `ActivitySnapshot.swift` | the app |
| ActivityKit calls | `WorkoutActivityDriver.swift`, same folder | the app |
| The Expo module | `WorkoutActivityModule.swift`, autolinked from `modules/` | the app |
| The type both sides share | `WorkoutActivityAttributes.swift`, one copy in each folder | both |
| The JavaScript binding | `apps/app/modules/workout-activity/index.ts` (`index.web.ts` is a stub) | the bundle |

- The app and the extension are two programs. ActivityKit pairs them by the name and coded shape
  of `WorkoutActivityAttributes`, so each compiles its own copy of that one file;
  `apps/app/src/lib/workoutActivity.guard.test.ts` fails when the copies differ. A field added to
  one side only makes the extension draw nothing, with no error anywhere.
- A `LiveActivityIntent` runs in the app's process, so the intents must be in the app target; the
  extension needs their types to draw a button. `_shared` is how one file gets into both. Only the
  app has the module, hence `#if canImport(LyftrWorkoutActivity)` there.
- Because the intent runs in the app, the log and the snapshot live in the app's own container
  (`Application Support/WorkoutActivity`). No App Group, no entitlement.
- The native module is absent in Expo Go, on Android, on iOS 16 and on the web: `WorkoutActivity`
  is `null` or `isSupported()` is false there, and nothing is started.
- **Words.** The extension has no strings of its own. Every label travels in the snapshot, made by
  `snapshotFormat` from the catalogue (`workouts.activity.*`, `workouts.rest.*`), so a new language
  needs nothing here. The intents' titles are English and never shown (`isDiscoverable = false`).
- The three pure Swift files import neither ActivityKit nor Expo, so they compile alone for the
  Mac. Keep it so: that is how they are tested.

## The dependency: `@bacons/apple-targets` 5.0.0, pinned exactly

Expo's prebuild makes the `ios/` folder from config (the repo has none), and a Live Activity needs
a second Xcode target, a widget extension. This config plugin adds that target at prebuild from
`apps/app/targets/<name>/expo-target.config.js`. It was chosen over Expo's own `expo-widgets`
because there a button in the activity only sends an event to JavaScript, so a press does nothing
when the app's JavaScript is not running. With hand-written Swift the button's own code can record
the press and redraw.

It is not released for Expo SDK 58 (its `main` follows SDK 55). The simulator job below is what
says it still works; rerun it before any Expo upgrade. Never add `expo-widgets` beside it: both
make a widget target and prebuild breaks.

## Tests

- `packages/shared/src/utils/remoteActions.test.ts`: the reducer and the snapshot, case by case
  (numbered as in the plan), and a seeded property test.
- `packages/shared/src/stores/workoutSessionRemote.test.ts`: set ids, the kept rest, the awaited
  save, and a property test over the real store, the real glue and a model of native
  (`testing/nativeActivityModel.ts`) with restarts at any point.
- `packages/shared/src/utils/remoteActions.fixtures.json`: one press on one snapshot and what
  native must show next. Jest runs it through `patchSnapshot`, the macOS job through
  `SnapshotPatch.swift`. Change the rule on one side and the other goes red.
- `apps/app/src/lib/workoutActivity.silent.test.ts`: with no native half (Android, Expo Go, iOS 16,
  the web) nothing is started and nothing listens.
- `apps/app/modules/workout-activity/tests/ActivityStoreTests.swift`: the native log itself (same
  press twice, stale button, publish racing a press, the line on disk before the redraw). Runs on
  the macOS job only; nothing on Linux compiles Swift.

## Building and seeing it

Nobody builds the native app on a laptop (Dev Setup). `.github/workflows/ios-sim.yml` runs on a
free macOS runner, on pushes to `feat/live-activity` and on demand: the Swift tests, prebuild, an
unsigned simulator build, then `apps/app/scripts/ios-sim-proof.sh` boots an iPhone simulator,
starts the app, locks it (Maestro's `pressKey: lock`), presses the buttons and saves screenshots
and the kept state. No signing, no Apple account, no secret.

The app is built once (job `build`) and pictured in two halves side by side (job `pictures`,
`PROOF_PART=presses` and `rests`), each on its own simulator, with the artefacts
`ios-sim-proof-presses` and `ios-sim-proof-rests`. Both halves answer the system's questions
and allow the alert first. A half that failed or got no runner runs again alone with
`gh run rerun <id> --failed`. Without `PROOF_PART` the script runs everything, as before.

The build is signed "to run locally" (identity `-`): no certificate, no team, no account. Builds with
no signature at all stood on the opening picture. Such a build has no entitlements, so the Keychain
read of the sign-in is the suspect; no run measured it. In the signed build the Keychain reads.

The proof build sets `EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE=1`: the app signs in to the demo account of
a backend the job starts on the runner, starts a made-up workout, and brings up any card of the
design's sheet when `lyftr://workouts/active?activity-sample=<name>` is opened
(`ACTIVITY_FIXTURES` in `src/lib/workoutActivitySample.ts`). No other build sets it.

The script reads the bundle id from `app.json` and finds each button's place on the screen from
`maestro hierarchy` (`ios-sim-locate.py`): inside a Live Activity the system reports positions in
the activity's own coordinates, so a tap by text lands somewhere else. The id is written nowhere
else in what this feature added (the extension's is relative, `.workout-activity`), and
`workoutActivity.guard.test.ts` keeps it so.

The job finds each button by its identifier (`la-done`, `la-undo`, `la-add`, `la-skip`, set in
`WorkoutLiveActivity.swift`), not by its words: words change with the design and the language. It
fails when a button is missing or a press did not change what the app keeps (the set count, the
rest), so a green run means the presses happened; `failures.txt` in the artefact says what did not.

**The end of a rest.** With the app asleep nothing redraws the card at the end of a rest but the
system (the stale date), and that redraw can come late. Measured in the simulator with the app
stopped: after a 60 s rest the card turned between 64 s and 166 s after the end, after a 90 s
rest between 5 s and 61 s, after a 180 s rest within 7 s. That fits a floor of about two minutes
from the activity's start before the system redraws; it is not proven. So the card must be true without the redraw: the clock is
`Text(timerInterval: …end, countsDown: true)`, which counts down to the end and stands on 0:00
there (the open `style: .timer` went on upwards, and "0:18" in the rest's colour read as time
left), and the line under the name says when the rest ends ("Rest until 2:24"), which is as true
after the end as before. When
the redraw comes the card turns to "Rest over". A thin line under the clock drains with the rest
(`ProgressView(timerInterval:)`, moved by the system) and is empty at its end.

**"Rest over" keeps the row's three places:** undo, "+15 s", and "Set n done" where "Skip"
stood. The system turns the card by itself about a minute after the end, and a thumb on its way
to "+15 s" must not find "Set n done" there. "+15 s" means what it meant a moment before: a rest
of 15 s from the press.

**The unit.** Native formats nothing, but it keeps the unit the card was written in
(`weight_unit` in the snapshot). A press can start the app's process with nobody looking; that
start reads the workout from the phone at once and the settings later, or never with no network.
Until the account's own unit is known it writes the card in the unit the card had
(`unitToShow`, `shownUnit()` of the module), never in the default one.

Until that redraw "+15 s" and "Skip" are still on the card, so they mean something after the end
too: "Skip" ends the rest, "+15 s" starts a rest of 15 s from the press (`restAfterPress` in
`remoteActions.ts`, the same rule in `SnapshotPatch.swift`, both run through the shared
fixtures). A rest that has run out may be gone from the app; a late "+15 s" names the set its rest follows,
and the rest as it was, so the app counts from the same rest the card did, after the latest tick
only. Known gap: a planned set removed in the app during that rest hides the latest tick, and a
late "+15 s" is then dropped when the app reads it; no set is touched. "Done", "Skip" and
"Undo" move the buttons, so a press within half a second after one of them is dropped: a second
tap on "Skip" must not land on "Set 4 done". The job pictures rests of 60, 90 and 180 s at 5 s
and 60 s after their end, with the app stopped.

Times of day ("Rest until 2:24", "No set since 14:05") are written by the card, not by the app:
the label carries `{t}` and the moment travels beside it, so the phone's own 12 or 24 hour form
is used.

**The card is dark in either appearance**, like the island, and draws its own ground: the lock
screen was seen to draw the card's white words on a light ground.

## A narrow island

From iOS 27 the system can draw the compact island narrower than usual: an iPhone on its side,
or two activities at once (`isDynamicIslandLimitedInWidth`). Then the leading side alone speaks
(the countdown while resting, else the plate and the set's place) and the trailing side is
empty, which the system hides (`WhenIslandIsNarrow`). The value exists only in the iOS 27 SDK,
so the code is behind `#if compiler(>=6.4)`; no build has compiled that branch yet, and the
first one with Xcode 27 must be watched.

## The alert at the end of a rest

One local notification, always under the name `lyftr.rest-end`, set for the end of the rest the
native snapshot holds. The snapshot is the only clock: `RestAlarmRule.plan` (pure, tested on the
runner) says what the phone should hold for a snapshot, and `RestAlarm.sync` makes it so. It is
asked for from the one place that redraws the card (`WorkoutActivityRemote.store`) and not waited
for there (`RestAlarm.follow`: in order, under a background task, after the press has returned;
waited for inside the press it held the card's redraw back by many seconds), so the alert
follows a press on the card with JavaScript asleep exactly as it follows the app: a tick sets it,
"+15 s" moves it (the same name again replaces the one before), skip, undo, finishing and
discarding remove it. Every call also takes a delivered alert off the screen. There is no timer
of our own and no second copy of the end.

- **With the app open there is only the haptic.** `RestOverHaptic` in `WorkoutSessionLayer`, which
  is mounted over every screen of the app, fires `haptic.restOver()`. Nothing is shown with the app
  in front: see "One place for notifications" below for why that still holds with a library that
  installs a notification delegate.
- **With the app away it is a vibration, not a noise.** Outside the app iOS lets an app vibrate
  the phone only through a notification, and a notification vibrates as part of its sound. So the
  default names a sound file that holds silence (`lyftr-rest-silent.wav`, written by
  `scripts/make-silent-sound.py`, copied into the app's bundle by the podspec's `resources`; the
  simulator job fails if the built app does not hold it, because the system would then play its
  own sound). Whether a silent file vibrates a locked iPhone, with the ring switch on and off, is
  for the iPhone to say.
- **The only words are the title**, `labels.rest_over` from the snapshot. No second line, and no
  sentence written in Swift.
- **It leaves the screen when it is answered:** a press on the card and a tick in the app go
  through `RestAlarm.sync`, which removes delivered ones; opening the app removes it too (the
  module listens for the app becoming active).
- **The person's choice** is "When a rest ends" in Settings (`RestAlertRow`): Vibrate (the
  default), With sound (the vibration and the phone's own sound), Off. It is kept on the phone (`stores/restAlert.ts` in
  `@lyftr/shared`) and rides in the snapshot as `rest_alert`, so native has it with JavaScript
  asleep. A snapshot that names no choice (a start of the app that has not read it yet) keeps the
  one native holds for that workout. Off sets no alert and removes a waiting one at once. With the
  phone's own permission off the row says so and opens the phone's settings.
- **Permission is asked where the app offers the buzz, and only by "Turn on".** The offer is made
  twice at most (`restAlertOfferDue`): on its own page at the end of setup, between the plan and
  the first workout (`RestBuzzStep`), and once more at the first rest after a "Not now" there
  (`RestBuzzOffer`). Someone who set up before the page existed meets it at their first rest.
  Once the system's question has been answered neither appears. Neither blocks: the setup page
  carries out the choice made on the plan whichever way it is answered. Native never asks by
  itself. The web has no alert, and both are skipped there.
- It is marked time-sensitive. That breaks through a Focus only in a build that has the
  entitlement `com.apple.developer.usernotifications.time-sensitive`, which `app.config.js` adds
  when the build's environment has `LYFTR_TIME_SENSITIVE=1`. EAS's pages list it among the
  capabilities it switches on for the app id when it can sign in to Apple; they do not say that a
  build with stored credentials only does so, and a profile without the capability fails at
  signing. So it is off unless asked for: try it once in a build that may fail.
- It follows the silent switch and the phone's notification settings. An alarm that rings
  through silence (AlarmKit) is not built.
- `activity-alarm.json`, beside the snapshot, is what the system held after the last change, read
  back from it. Nothing outside the app can ask the system, so the simulator proof reads this.

## The alert on Android

`lib/restAlarm.ts`, through expo-notifications, under the same name `lyftr.rest-end`. The rule is
the iPhone's: the end of the rest is the only clock (the session store's `restEndsAt`, which the
snapshot's `rest.ends_at` is made from), and the choice is the same Vibrate / With sound / Off.
A tick sets it, "+15 s" moves it, skip, pause, undo, finishing and discarding remove it. It is
JavaScript, which is enough here: Android has no lock screen card, so a rest only changes while
the app runs. A rest that runs out with the app away leaves its alert to arrive; opening the app
takes it off, whether it has arrived or not.

- Two channels, `lyftr.rest-vibrate` and `lyftr.rest-sound`: Android fixes a channel's sound when
  it is made, and from then on it is the person's to change in the phone's settings. Their names
  are in the app's language.
- A notification with neither `sound` nor `vibrate` in its content is marked silent by the library
  whatever the channel says, so both are set on the content too.
- **On time needs "Alarms & reminders".** `app.json` declares `SCHEDULE_EXACT_ALARM`. The person
  allows it on Android's own page; it is not granted on a fresh install from Android 14, and below
  Android 12 nothing is asked. Allowed, the library uses `setExactAndAllowWhileIdle`. Not allowed,
  `setAndAllowWhileIdle`: never early, and late. Measured
  on an API 36 emulator with rests of 60, 90 and 120 s: allowed, 0.02 to 0.05 s late, in the
  background, with the screen off and in Doze; not allowed, up to 90 s. Android promises only
  "within one hour", more under battery saver or Doze.
  `USE_EXACT_ALARM` is not declared: Play allows it to alarm, timer and calendar apps. The
  library's `alarmClock` delivery is not used: it puts an alarm icon in the status bar.
  https://developer.android.com/develop/background-work/services/alarms
  https://support.google.com/googleplay/android-developer/answer/16558241
- **The page is explained and opened once by itself** (`restAlertExactDue`): after "Turn on" at
  the end of setup or in Settings, or on switching the choice back from Off, and only with
  notifications allowed and no workout running. "Turn on" at the first rest is in the middle of a
  workout, so there it comes once that workout's finish page is left (`ExactAlarmAfterWorkout`).
  "Not now" is an answer: it never comes by itself again. Until it is allowed, Settings says the alert may come late and has a button to the page.
- **A tap opens the running workout** (`useRestAlertTap`). The content carries where it leads, and
  `onTap` in `lib/notifications.ts` hands it over once for each tap, also for the tap that started
  the app. The hook is mounted with the app's own pages and waits for the workout to be read from
  the phone, then goes by `router.navigate`, so the tab rules hold and Back returns. With no
  workout running a tap only opens the app.
- **The icon** (`assets/notification-icon.png`, set in the plugin with the brand colour) is the app
  icon's barbell in white on transparent, with thicker parts so that it reads at 24 px. Android
  draws only its shape. Without one it takes the app icon, which is a filled square: a white disc.
- **Allowed mid-rest**, the running alarm is set again, exact, when the app is back in front.
  **Withdrawn**, Android stops the app and drops its exact alarms: the alert of a rest then running
  is set again, inexact, only when the app is next opened.
- **What Android says about the permission.** From 13 on the library answers "denied" for a phone
  never asked, so `canAskAgain` decides between the question and "Open Settings"
  (`lib/notifications.ts`). A refusal in the system's dialog leaves one more question; a second
  one leaves only Settings, and so does closing the first dialog without an answer (the library
  cannot tell that from a final no).

## One place for notifications

`lib/notifications.ts` (with a `.web.ts` twin) is the only file that imports expo-notifications,
and only Android calls it. The iPhone's rest alert stays native, because `+15 s` and Skip on the
lock screen move or remove it while JavaScript sleeps. The library's native half is still in the
iPhone app and shares its `UNUserNotificationCenter`:

- The library's `NotificationCenterManager` makes itself the centre's delegate at launch.
  `RestAlarm.swift` sets no delegate and no categories, and it only adds and removes requests
  under its own name, so neither side replaces anything of the other's.
- With no JavaScript handler the delegate answers `willPresent` with `[]`, and Android presents
  nothing in front: the same as before the library.
- **Importing the library installs a default handler that shows banner, list and sound.**
  `lib/notifications.ts` takes it off with `setNotificationHandler(null)` as it loads it. Never set
  a handler of ours that answers "nothing": after 3 s without an answer the library shows the
  notification. `notifications.test.ts` holds it.
- Push is off: the config plugin in `app.json` has `enableRemoteNotifications: false`, which keeps
  `aps-environment` out of the entitlements (without the option, prebuild adds it). The option
  exists from expo-notifications 58.1; `notifications.test.ts` holds the setting.

## Build switches

Read from the app's Info.plist by the native module; `app.config.js` sets them from the build's
environment, all off unless the value is `1`.

| Environment | Does |
|---|---|
| `LYFTR_TIME_SENSITIVE` | adds the time-sensitive entitlement (above) |
| `LYFTR_ACTIVITY_HAPTIC` | a vibration for each press on the card that was taken |
| `LYFTR_ACTIVITY_MOVING_FIGURE` | the figure on the card moves between two poses |
| `LYFTR_ACTIVITY_REST_LINE=0` | leaves the draining rest line out (on unless set to 0) |

The rest line is the one thing on the card that moves without a stop. A test driver that waits
for a still screen (Maestro, XCUITest) waits out its limit at every step while it is drawn: in
the simulator job each step on a resting card took 30 to 150 s, and the rests had run out before
they were looked at. So that job builds without the line and does not picture it (a step that switched
it on in the built app and installed that again never showed a card). Whether the line empties by
itself is for the iPhone to show.

## A vibration for a press (experiment)

UIKit's haptics work only while the app is in front, so a press on the card is silent in the
hand. With `LYFTR_ACTIVITY_HAPTIC=1` the door the intents come through
(`WorkoutActivityRemote.press`) plays the system vibration (`kSystemSoundID_Vibrate`) once for a
press that was written down, never for one that was dropped or refused. Nobody knows whether the
system lets it through from the lock screen: only a real iPhone tells. No undocumented sound ids.

## The exercise's figure

The snapshot's face carries a figure name (`figureNameOf`: the catalogue name in small letters,
digits and hyphens; none for an exercise of the person's own). The extension draws
`figure-<name>.webp` (or `.png`) where its bundle holds that file, on the lock screen and in the
expanded island; a name it has no file for keeps the gear drawing. The compact island keeps the
plate: at 22 pt a figure is a blot of colour. A build whose figures are kept under other names
passes its own lookup to `snapshotFormat({ figure })`.

**The figure files are not in this repository.** It holds one plain placeholder
(`figure-placeholder.webp`, with its second pose) so the proof has something to draw; a build
that ships figures adds its files to `targets/workout-activity/` on its own branch. The list
pictures (132 px, WebP) of all 698 figures are 4.6 MB together; one decoded is 70 KB, against
the 30 MB a widget extension may hold.

### The moving figure (demo)

With `LYFTR_ACTIVITY_MOVING_FIGURE=1` a figure that has a second pose (`figure2-<name>`) goes
from one to the other every second. A Live Activity cannot animate; the one thing the system
redraws unasked is a timer text. Each pose is masked by a clock set in a font of our own whose
digits are a full block or nothing (`LyftrBeatA`: even digits are the block, `LyftrBeatB`: the
odd ones), cut down to its last digit. `scripts/make-beat-fonts.py` writes both files byte by
byte; the runner checks that they are the script's and that the system takes them. With Reduce
Motion, or the screen dimmed (Always-On), the first pose stands still. No `fixedSize` on a timer
text: the row is given its width and clipped.

Every call used is public, but Apple is reported to call the trick unsupported. It is a demo: it
goes into no store build without the owner's yes.

## What a simulator cannot say

Whether a press works on a phone that Face ID has not unlocked (the intents ask for
`authenticationPolicy = .alwaysAllowed`; Apple's pages disagree on whether that is honoured), how
long the system lets the press run, what happens after hours in a pocket, and how promptly the
picture turns to "rest over" when the rest ends with the app asleep. Those need a real iPhone.

Whether the alert at the end of a rest sounds and vibrates on a locked phone, and what a Focus
does with it: the simulator shows that the request is held, moved and removed, not what is heard.
Whether the vibration for a press is felt at all. Whether the moving figure moves on a real lock
screen, in the island and with Always-On, and what it costs the battery: the simulator's film
shows the poses taking turns, no more.
