# Google Play

What the Play Console asks for, answered from the code, plus the listing draft and the
owner's steps. Package `local.lyftr.app`. Checked against the linked Google pages on
4 November 2026 and corrected on 23 December 2026; recheck anything marked *unverified* when
you fill the form.

## Build and upload

- `apps/app/eas.json` → `build.play`: `app-bundle`, `autoIncrement`, store
  distribution, and `EXPO_PUBLIC_PLAY_STORE=1`, which puts the store library in
  ([the two Android builds](guides/demo-and-registration.md#the-store-revenuecat)); `cli.appVersionSource: remote`, so EAS owns `versionCode` (shared with
  preview APKs, so it only ever goes up). `submit.play.android`: track `internal`,
  `releaseStatus: draft`.
- Target API: Expo SDK 58 builds with compileSdk 37 / **targetSdk 36**
  ([Expo SDK table](https://docs.expo.dev/versions/latest/)), which meets Play's rule for
  new apps from 31 Aug 2026
  ([target API requirements](https://developer.android.com/google/play/requirements/target-sdk)).
  Nothing in the repo overrides it. Read again on 1 January 2027: 36 is still the number.
- `.github/workflows/play-submit.yml` (manual only): builds the AAB on the runner with the
  EAS keystore, checks it, then `eas submit` to internal as a draft. Needs `EXPO_TOKEN` and
  a Play service-account key uploaded to EAS (never committed; the workflow header has the
  steps). Releasing a draft to testers is done in Play Console. The workflow has never run.
- A store build's version is three plain numbers (`1.0.0`): `app.config.js` fails a
  `play` build without one, on a runner or on hosted EAS. It also fails one without the values in
  [Small fixes](guides/updates.md#values-to-set-at-expo), and an Android build of `production`.
- Do not use `eas-build.yml` for Play: it builds on hosted
  EAS, where `LYFTR_VERSION` from the runner never arrives
  ([Expo: config mismatch](https://github.com/expo/fyi/blob/main/eas-config-mismatch.md)),
  so the build now stops with an error.
- Signing: the upload key is the EAS-held keystore. With Play App Signing, Play re-signs
  for users unless Play is given our own app signing key **before the first closed or
  production release**
  ([app signing](https://support.google.com/googleplay/android-developer/answer/9842756)).
  Give it that key, and Play installs and GitHub-release APKs can update one another; keep
  an offline backup of it.
- Package id: permanent after the first upload. `local.lyftr.app` is a placeholder; decide
  it, with the name, before anything is uploaded. The one place to change it is
  `android.package` in `apps/app/app.json`; then correct the texts that name it (this page,
  the header of `play-submit.yml`, the site's delete-account page).
- Developer verification: from 2027 certified Android phones also refuse unregistered apps
  installed outside Play, updates included. Creating the app in Play Console registers the
  id; add the GitHub signing key there too
  ([developer verification](https://developer.android.com/developer-verification)).

## Permissions (final manifest)

`INTERNET`, `VIBRATE` (haptics), `CAMERA` (barcode scanner, requested when the scanner
opens, with a "denied" state that explains how to re-enable). `app.json`
`android.blockedPermissions` strips `SYSTEM_ALERT_WINDOW`, `READ/WRITE_EXTERNAL_STORAGE`
(template and `expo-file-system` defaults the app never uses) and `RECORD_AUDIO`.
AndroidX and Play-services libraries can still merge normal permissions (for example
`ACCESS_NETWORK_STATE`, and `USE_BIOMETRIC` / `USE_FINGERPRINT` from the secure store): check
the list Play shows under App bundle explorer after the first upload. The Play build adds
`com.android.vending.BILLING` (Pro) and `SCHEDULE_EXACT_ALARM` (the end of a rest, on time; the
person grants it in the phone's settings). Google asks a declaration for `USE_EXACT_ALARM`, which
the app does not use ([policy](https://support.google.com/googleplay/android-developer/answer/16558241)). Choosing a photo uses
the system photo picker and needs no permission.

At target SDK 37 the app will not reach a server on the home network until the person
allows it ([local network permission](https://developer.android.com/privacy-and-security/local-network-permission));
plan that prompt before Play asks for 37.

## Data safety

Google counts data as *collected* when it leaves the device, including to a server that
is not yours, and counts SDK traffic too
([Data safety help](https://support.google.com/googleplay/android-developer/answer/10787469)).
Lyftr sends user data only to the server the user enters, which the project does not run
(the hourly-wiped demo aside), so a narrow reading would declare nothing; peers such as
Home Assistant and Immich declare only device IDs. The answers below take the safer
reading and declare what reaches *any* server. Not shared: every transfer is to the
user's own server or user-initiated.

| Data type | Collected | Shared | Optional | Purpose | Notes |
|---|---|---|---|---|---|
| Personal info → Email address | Yes | No | No | Account management, App functionality | sign-in identity |
| Personal info → Name | Yes | No | Yes | App functionality | display name |
| Personal info → User IDs | Yes | No | No | Account management | server account id |
| Health and fitness → Fitness info | Yes | No | No | App functionality | workouts, programs |
| Health and fitness → Health info | Yes | No | Yes | App functionality | bodyweight, food diary |
| App activity → Other user-generated content | Yes | No | Yes | App functionality | notes, saved foods |
| App activity → In-app search history | Yes | No | Yes | App functionality | food searches go to the server, which asks Open Food Facts |
| App info and performance → Diagnostics | Yes | No | Yes | Analytics | Google ML Kit, only when the barcode scanner runs ([ML Kit disclosure](https://developers.google.com/ml-kit/android-data-disclosure)) |
| App info and performance → Crash logs | Yes | No | No | Analytics | Expo's update service in the store build: the error text of a fix that failed to start ([Expo's answers for this form](https://docs.expo.dev/eas-update/store-privacy-declarations/)) |
| Device or other IDs | Yes | No | No | App functionality, Analytics | the random installation id sent to Expo with each question for a fix; also ML Kit's per-installation id when the barcode scanner runs |
| Photos and videos → Photos | Yes | No | Yes | App functionality | pictures attached to custom exercises, uploaded to the user's server, or to ours with an account there once photos are on; camera frames of the barcode scanner are processed on device only |
| Files and docs | Yes | No | Yes | App functionality | a workout history file you choose to import |
| Financial info → Purchase history | Yes | No | No | App functionality, Analytics | Pro on our server: RevenueCat gets what was bought in Google Play, with the account's random `shop_id` ([RevenueCat's answers for this form](https://www.revenuecat.com/docs/platform-resources/google-platform-resources/google-plays-data-safety)) |
| Location → Approximate location | Yes | No | No | App functionality | the same page asks for it: RevenueCat can tell the country from the IP address |
| Precise location, Contacts, Messages, Audio, Calendar, Web browsing | No | | | | |

- **Required, not optional,** for Expo's two rows, although Settings has a switch: it is on from the
  start, so the app sends them before anybody chooses. That is also how Expo fills the form.
- **Encrypted in transit:** owner decision. ML Kit uses HTTPS; app↔server traffic is HTTPS
  only when the user's server is `https://`, and the app allows `http://` for LAN servers.
  The strictly true answer is **No**.
- **Account deletion:** Yes. In app: Settings → Delete account (`DELETE /api/v1/me`,
  cascades every user table). Web link:
  `https://lyftr-app.pages.dev/delete-account/`. The developer name on that page must be
  the one Play shows, and its package id the final one.
- **Privacy policy URL:** `https://lyftr-app.pages.dev/privacy/`.
- Keep "no analytics" out of the listing: the ML Kit rows above are declared with purpose
  Analytics, and a listing that says otherwise reads as misleading next to them.

## Other App content forms

- **Health apps declaration**
  ([help](https://support.google.com/googleplay/android-developer/answer/14738291)):
  Health and fitness → *Activity and Fitness*, *Nutrition and Weight Management*. Nothing
  under Medical, not a medical device, no health research.
- **Content rating (IARC):** a utility/fitness app. No violence, sexual content, profanity,
  drugs or gambling; users cannot talk to or share content with other users; no location
  sharing; digital purchases: yes, Pro. Expect the lowest rating in every region.
- **Target audience:** 18 and over (keeps it out of the Families policy; the privacy
  policy says it is not directed at children). Not designed for children.
- **Ads:** No ads.
- **News, government, financial features, COVID:** No.
- **Account type:** Google requires an Organization account for "Health apps, such as
  Medical apps and Human Subjects Research apps"
  ([account types](https://support.google.com/googleplay/android-developer/answer/10788890)).
  Fitness and nutrition apps under a person's name are live on Play, so a personal account
  is very likely accepted; Google's text does not say so outright.
- **Trader status** (shown in the EU): the owner answers. Before publishing Google also asks
  for a real Android phone in the Play Console app and a public developer email.
- **Health policy** ([text](https://support.google.com/googleplay/android-developer/answer/16679511)):
  the store description must say the app is not a medical device and does not diagnose,
  treat, cure or prevent any medical condition, and users must be reminded to ask a
  healthcare professional. The description below does both; in the app the same is said
  under Settings, Credits, Good to know.
- **Exercise photos and instructions:** no right to publish the catalogue's can be shown
  ([free-exercise-db](https://github.com/yuhonas/free-exercise-db),
  [exercises.json](https://github.com/wrkout/exercises.json/blob/master/CONTRIBUTING.md#exercise-images)).
  The phone apps load and show none of its photos (`cataloguePhoto.ts`); the instructions, which come
  from the person's own server, are still open. Keep both out of every store picture.

## App access (reviewer instructions)

All functionality needs a server and a sign-in. Paste into App access → "All or some
functionality is restricted":

> Lyftr connects to a server the user runs. For review we run a public demo.
> 1. Open the app and tap "Try demo account" on the first screen. You are signed in.
> 2. By hand instead: tap "I already have an account", enter `https://lyftr-demo.fly.dev`,
>    tap "Test & save", then sign in with email `demo@lyftr.local`, password `password123`.
> The demo account has 10 weeks of sample workouts, food and weight data. The demo server
> resets to that sample data every hour, so anything you add disappears at the top of the
> hour. To test account deletion (Settings → Delete account), sign out, then create a new
> account with "Get started" on the same server address, so the shared demo account stays
> available.
> The camera is used only to scan food barcodes and to take a picture for an exercise you
> create.

Pre-launch report: the automated crawler starts with no server address, so unless Play's
pre-launch settings can supply one it will mostly see the sign-in screen. That limits the
report, it does not fail review.

Demo server: `fly.toml` already has `auto_stop_machines = false`,
`min_machines_running = 1`, so it does not sleep. Before submitting, confirm it answers
(`curl https://lyftr-demo.fly.dev/api/v1/info` shows `"demo_mode":true`) and keep it
running for the whole review and closed test.

## Store listing draft

- **App name** (≤30): `Lyftr: Self-Hosted Fitness` (26)
- **Short description** (≤80): `Log workouts, food and body weight on a server you run yourself.` (64)
- **Category:** Health & Fitness. **Tags:** pick from Play's list (fitness tracking,
  workout tracker, calorie counter if offered; *unverified* which tags exist).
- **Contact:** website `https://lyftr-app.pages.dev`; email is the owner's choice (Play
  requires one).
- **Full description** (≤4000):

> Lyftr is an open-source workout and nutrition tracker for people who want to keep their
> data on their own server.
>
> You need a Lyftr server: run it yourself with Docker on a home server, NAS or VPS (free,
> open source under AGPL-3.0, setup guide at lyftr-app.pages.dev), or try the public demo first.
>
> WORKOUTS
> • One tap a set: finish it and a plate slides onto your bar. Or see the sets as a list
> • Last time's numbers beside the set you are on, a mark for a new best, a rest timer
> • Your week fills up with plates, one for every working set
> • A new account answers four questions and gets a first plan; build your own programs
> • Exercise library of 800+ exercises with drawings and the muscles they work, and your own
>
> NUMBERS
> • History with a calendar, and every time you did an exercise
> • Progress on your lifts, new bests and a year in review
>
> FOOD AND WEIGHT
> • Food diary with calories and macros, searches Open Food Facts
> • Barcode scanner to log packaged food
> • Body weight with a 7-day average
>
> YOUR DATA, YOUR SERVER
> • Everything is stored on the server you connect to, not with us
> • No ads. Free with your own server
> • Delete your account and everything in it from Settings at any time
> • Same account in the browser: your server also serves the web app
>
> HTTPS is recommended; plain HTTP works on a home network and the app marks it as not
> encrypted. English and Spanish.
>
> Lyftr is not a medical device and does not diagnose, treat, cure, or prevent any medical
> condition. Ask a doctor or another health professional for medical advice.

  (Every bullet should be re-checked against the release being submitted. Do not write "no tracking" or "no analytics": see Data safety.)
- **Release notes** (first release): `First Google Play release. Log workouts, programs, food and bodyweight on your own Lyftr server.`

## Assets (`apps/app/store/android/`)

| File | Google's spec ([graphics](https://support.google.com/googleplay/android-developer/answer/9866151)) | Ours |
|---|---|---|
| `icon-512.png` | 512×512, 32-bit PNG with alpha, ≤1024 KB | 512×512 RGBA from `assets/icon.png`, 17 KB |
| `feature-graphic.png` | 1024×500, JPEG or 24-bit PNG, no alpha | 1024×500 RGB PNG |
| `phone/*.jpg` | 2–8 per device type, JPEG or 24-bit PNG, 320–3840 px, long side ≤2.3× short, ≤8 MB; 9:16 at ≥1080×1920 recommended | seven 1080×1920 JPEGs, dark and light |

The pictures now in the folder show the old design, and some show catalogue photos: replace
the phone set and the feature graphic before the listing goes up. No tablet screenshots:
optional.

## Owner steps, in order

1. Decide the name, the package id and the account type, then create the developer account; identity and device
   verification; accept agreements.
2. Check the privacy and deletion pages (both live) name the final developer and package id.
3. Create the app (the final id, free, app not game), fill App content using this
   page, upload the listing text and assets.
4. Create a Google Cloud service account, grant it release access in Play Console, upload
   its JSON key to EAS; add `EXPO_TOKEN` if missing.
5. Run "Google Play (internal draft)" in Actions, or upload the AAB by hand; roll the draft
   out to internal testers; read the pre-launch report.
6. Closed test: 12+ testers opted in for 14 continuous days, then apply for production
   ([new personal accounts](https://support.google.com/googleplay/android-developer/answer/14151465)).
7. Production release, staged rollout.
