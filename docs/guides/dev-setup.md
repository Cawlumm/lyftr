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

`apps/app/eas.json` defines **`preview` and `production` only** — no `development` profile, so nothing produces a `developmentClient` build; add one if you need native modules on device. For JS-only work, **Expo Go plus `npx expo start` loads the working tree directly**.

Emulator: the backend is at `http://10.0.2.2:3000`, or over an `adb reverse` tunnel — check `adb reverse --list` first. Maestro flows are not in the repo (`apps/app/.maestro/` is gitignored).
