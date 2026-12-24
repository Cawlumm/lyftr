# Live Activity (iOS)

**The rule: native only writes a tap down and redraws; JavaScript alone changes the workout.**

The running workout shows on the iPhone's lock screen and in the Dynamic Island. This guide is the
home of everything about it.

## Where the pieces are

| Piece | Where | Compiled into |
|---|---|---|
| The pictures (SwiftUI) | `apps/app/targets/workout-activity/` | the widget extension |
| Start, update, end | `apps/app/modules/workout-activity/ios/` (a local Expo module, autolinked from `modules/`) | the app |
| The type both sides share | `WorkoutActivityAttributes.swift`, one copy in each folder above | both |
| The JavaScript binding | `apps/app/modules/workout-activity/index.ts` (`index.web.ts` is a stub) | the bundle |

The app and the extension are two programs. ActivityKit pairs them by the name and coded shape of
`WorkoutActivityAttributes`, so each compiles its own copy of that one file;
`apps/app/src/lib/workoutActivity.guard.test.ts` fails when the copies differ. A field added to one
side only makes the extension draw nothing, with no error anywhere.

The native module is absent in Expo Go, on Android and on the web: `WorkoutActivity` is `null` there
and every caller must take that.

## The dependency: `@bacons/apple-targets` 5.0.0, pinned exactly

Expo's prebuild makes the `ios/` folder from config (the repo has none), and a Live Activity needs
a second Xcode target, a widget extension. This config plugin adds that target at prebuild from
`apps/app/targets/<name>/expo-target.config.js`. It was chosen over Expo's own `expo-widgets`
because there a button in the activity only sends an event to JavaScript, so a tap does nothing
when the app's JavaScript is not running. With hand-written Swift the button's own code can record
the tap and redraw.

It is not released for Expo SDK 58 (its `main` follows SDK 55). The simulator job below is what
says it still works; rerun it before any Expo upgrade. Never add `expo-widgets` beside it: both
make a widget target and prebuild breaks.

## Building and seeing it

Nobody builds the native app on a laptop (Dev Setup). `.github/workflows/ios-sim.yml` runs on a
free macOS runner, on pushes to `feat/live-activity` and on demand: prebuild, an unsigned
simulator build, then `apps/app/scripts/ios-sim-proof.sh` boots an iPhone simulator, starts the
app, locks it and saves screenshots as the job's artefact `ios-sim-proof`. No signing, no Apple
account, no secret is involved.

The proof build sets `EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE=1`, which makes the app start a sample
activity at launch (`src/lib/workoutActivitySample.ts`). No other build sets it.
