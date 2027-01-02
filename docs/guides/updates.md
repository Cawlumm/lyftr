# Small fixes over the air

**The rule: a fix is loaded quietly and used at the next start. It never changes the phone's database, and none is sent without the founder's yes.**

A build from a store can load new JavaScript and pictures from Expo (`expo-updates`) without a store review. It is for faults, wording and looks. A new feature goes through the store (Apple's rule 2.5.2).

## Who asks, and when

- **Store builds only.** `LYFTR_UPDATES=1` in the `production` and `testflight` profiles of `eas.json` turns it on in `app.config.js`. The APK on GitHub, Expo Go, development and the web have `updates.enabled: false`.
- **The app asks, never the library.** `checkAutomatically` is `NEVER`; the one request is made in `src/lib/smallFixes.ts`, 5 seconds after the start and when the app comes back to the front, at most every 4 hours. Settings, About, "Get small fixes automatically" is on from the start. Off, there is no request at all. A choice that cannot be read counts as off.
- **The start never waits** (`fallbackToCacheTimeout: 0`), and nothing is asked or loaded while a workout is running.
- **Nothing restarts the app for a fix.** No code may call `reloadAsync` (`smallFixesBuild.guard.test.ts`). `src/lib/newZone.ts` alone loads the JavaScript again, for a new time zone ([time](time.md)), and that keeps the same bundle. A loaded fix is used when the app is next started from nothing.
- If the phone ends the app in the middle of a workout, the next start does use a fix that was loaded before the workout; the library has no way to hold it back. So a fix must read a workout in progress exactly as the build stored it.

## Which builds a fix reaches

The runtime version is a fingerprint (`fingerprint.config.js`), worked out for the build and again for the fix. Only the same one matches. Three things go into it:

- the native part: Expo's own rules, with our modules, plugins and config;
- the phone's database: `packages/shared/src/phone/upgrades.ts`, to the letter;
- every `EXPO_PUBLIC_` value. They are written into the JavaScript, so a fix made without one would switch off accounts or Pro.

If any of them differs, the fix reaches no phone, which is harmless. The version and build number are not part of it.

To see it without sending anything (no request is made):

```bash
cd apps/app && LYFTR_UPDATES=1 npx expo-updates runtimeversion:resolve --platform ios
```

## What the guard refuses

`scripts/fix-guard.mjs <commit of the store build>` runs first in "Send a fix to store builds" (`.github/workflows/send-fix.yml`). It refuses a fix that is not made on top of that build, and one in which `upgrades.ts` differs: the older code cannot open a newer database, so such a fix could not be taken back. It compares that file only. A fix that stores something in a new shape without a new step is just as hard to take back: check for that by reading the change.

## Sending a fix

**Each step below needs the founder's yes for that fix and that step.** The commands write to Expo's servers.

Once, before the first fix: create the environment `store-fixes` on GitHub with the founder as required reviewer and the secret `EXPO_FIX_TOKEN` in it. The build's `EXPO_PUBLIC_` values are in the EAS environment `production`, as plain text or sensitive (a secret value is not available to a fix). Tag the commit of every store build, for example `store-1.0.0` (not `v…`: that starts a release).

1. **Make it.** Branch from the store build's tag, change only what is broken, and let the whole CI run pass.
2. **Our own phones.** Actions, "Send a fix to store builds", on that branch: the build's tag, its version, channel `test`. On a phone with the TestFlight build of channel `test`: open the app, wait a minute, close it fully, open it again. Look at the fix, a workout, the food diary and Settings.
3. **10 %.** The same workflow, channel `production`, 10 percent. Compare the runtime version in the log with the build's on expo.dev; if they differ, nobody gets it. Wait a day. Read the update's failed starts on expo.dev and the mail.
4. **Everybody.** `cd apps/app && eas update:edit`, choose the update, 100 percent.
5. **Put the fix on `main`** as well, or the next store version brings the fault back.

**Google Play:** choose `android`; the workflow then takes the `play` profile's values. No Android build listens to the channel `test` yet, so step 2 is not possible there: start at a low percentage.

Another fix cannot start on `production` while one is at less than 100 percent.

## Taking it back

Phones that have the fix load the older state when they next ask, and use it at the start after that. It is not immediate, and somebody who switched fixes off meanwhile keeps what they have.

| Where it stands | Command in `apps/app` | What phones get |
|---|---|---|
| Less than 100 % | `eas update:revert-update-rollout` | what was there before |
| Everybody, an earlier fix was good | `eas update:rollback`, a published update | that earlier fix |
| Everybody, nothing earlier was good | `eas update:rollback`, the embedded update | the version from the store |

If a fix crashes at the start, the library itself goes back to the last version that worked on that phone.

Try sending and taking back once on channel `test` before the first launch.

## Values to set at Expo

On expo.dev, project, Environment variables, environment `production`. The `production`, `play` and `testflight` profiles all read it, and so does a fix. Names only here: this repository is public. An iPhone build with the `production` profile and an Android build with the `play` profile stop and name every value they are missing.

| Name | What it is | Missing |
|---|---|---|
| `LYFTR_VERSION` | the version people see, three plain numbers | every store profile stops |
| `EXPO_PUBLIC_PHONE` | `1`: the app that keeps its data on the phone | stops |
| `EXPO_PUBLIC_CLOUD_SERVER_URL` | https address of the hosted server | stops |
| `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | Google sign-in, the iPhone client made for `com.yellowstapler.workout` | stops |
| `EXPO_PUBLIC_APPLE_SIGN_IN` | `1`: Apple's button and its entitlement | stops |
| `EXPO_PUBLIC_REVENUECAT_IOS_KEY` | the shop's public key for the Apple app | stops, unless `LYFTR_WITHOUT_PRO=1` |
| `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` | the shop's public key for the Play Store app | `play` stops, always |
| `LYFTR_TIME_SENSITIVE` | `1`: the rest alert gets through a Focus; the signing profile must allow it | an ordinary alert |

All as plain text or sensitive, never secret. `LYFTR_UPDATES` and `EXPO_PUBLIC_PLAY_STORE` come from `eas.json`. Leave the `LYFTR_ACTIVITY_*` experiments and the test switches (`TEST_SWITCHES` in `app.config.js`) out: `testflight` has its own in `eas.json`. The app's number in App Store Connect is asked for by `eas submit`; do not write it into `eas.json`.

The iPhone's id is `com.yellowstapler.workout`, permanent after the first upload. Android still has the placeholder `local.lyftr.app`; the one place to change it is `android.package` in `apps/app/app.json` ([Google Play](../GOOGLE_PLAY.md)).

## What the stores and the privacy policy say

Expo gets a random installation id and the IP address with each question, and the error text when a fix fails to start ([Expo's page](https://docs.expo.dev/eas-update/store-privacy-declarations/)). "No ads, no tracking" stays true. Never write "we collect nothing" about a store version.

**App Store Connect, App Privacy**, in addition to what the account and Pro need:

| Type | Collected | Linked to the person | Tracking | Purpose |
|---|---|---|---|---|
| Identifiers: Device ID | Yes | No | No | App Functionality, Analytics |
| Diagnostics: Crash Data | Yes | No | No | App Functionality |

Apple has one answer for each type. In a build that sells Pro, Device ID is already declared as linked for the payment service ([Demo mode and registration](demo-and-registration.md)), so there the answer is **linked**.

Google's form is in [Google Play](../GOOGLE_PLAY.md), the public text in `site/src/content/docs/privacy.md`. Expo is free up to 1,000 people a month who load a fix.
