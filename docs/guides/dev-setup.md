# Dev Setup

```bash
cd backend && go run .                  # :3000 — `.`, not main.go: package main spans several files
cd apps/app && npx expo start --web     # :8081, point it at :3000
docker compose up -d                    # prod, needs .env with JWT_SECRET
```

- Go 1.26 required — Dockerfile must use `golang:1.26.11-alpine`.
- Build the backend via `backend/build.sh` (both Dockerfiles invoke it) — never `go build` by hand. It is the single source of the version ldflag (`-X …/config.buildVersion=${VERSION:-dev}`) that CI's `version-smoke` asserts on. Note `.`, not `./...`.

## Mobile builds — MANDATORY

**Never build the app locally.** No `expo run:android`/`run:ios`, no `expo prebuild` + Gradle, no `eas build --local` (`prebuild` writes an untracked `apps/app/android/` and rewrites the `android`/`ios` scripts in `package.json`). Build through the **EAS CLI** (cloud) or a CI runner:

```bash
cd apps/app && eas build --platform android --profile preview
```

`apps/app/eas.json` defines **`preview` (the APK on GitHub), `production` (the App Store), `play` (Google Play, the only Android build that sells Pro) and `testflight` (production's twin for our own phones, channel `test`)** — no `development` profile, so nothing produces a `developmentClient` build; add one if you need native modules on device. For JS-only work, **Expo Go plus `npx expo start` loads the working tree directly**.

### Upgrading Expo: the exercise figures

The moving figures (`apps/app/assets/figures/*.avif`) are see-through AVIF loops. expo-image 58 decodes them on iOS with libdav1d. **From expo-image 59.0.3 iOS uses Apple's decoder, and before iOS 26.5 that loses the see-through part of a loop** ([expo#54985](https://github.com/expo/expo/pull/54985)): every figure would stand in a solid box. With SDK 59 or later, until iOS 26.5 is the oldest version we support:

- set `enableLibdav1d: true` for the `expo-image` plugin in `app.json`, and add `expo-image` to `buildFromSource`, which that option needs;
- look at a moving figure on an iPhone before iOS 26.5, in light and dark. Expo Go cannot show it, because it has its own build of expo-image.

`figures.test.tsx` fails on the upgrade as a reminder.

### The exercise figures in the web export

The phone holds every figure as a module (`figures.generated.ts`). In the browser that would cost some 250 bytes of script for each one, so the export has one short list (`webFigures.generated.ts`, about 11 bytes a figure) and the pictures as plain files in `/assets/figures/`. **A file's name is a hash of the figure's pictures**, because nginx tells browsers to keep `/assets/` for good. `scripts/exercise-figures.py` writes both lists; `npm run export:web` copies the files, so a bare `expo export` has none and every exercise falls back to the drawn body. `figureFor.web.test.ts` fails when a figure changed and the list did not.

Emulator: the backend is at `http://10.0.2.2:3000`, or over an `adb reverse` tunnel — check `adb reverse --list` first. Maestro flows are not in the repo (`apps/app/.maestro/` is gitignored).
