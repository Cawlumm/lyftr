<p align="center">
  <img src="docs/banner.png" alt="The word lyftr beside the kettlebell mascot holding a loaded barbell" width="100%" />
</p>

<p align="center">
  <b>Self-hosted workout &amp; nutrition tracker.</b><br />
  Free, open source, and yours to run. One app for the browser and Android, one SQLite file for your data.
</p>

<p align="center">
  <a href="https://lyftr-demo.fly.dev">Live demo</a> ·
  <a href="https://lyftr-app.pages.dev">Docs</a> ·
  <a href="https://github.com/Cawlumm/lyftr/releases">Download APK</a> ·
  <a href="https://discord.gg/hfFWsrebQA">Discord</a>
</p>

<!-- include_prereleases is load-bearing: every release ships prerelease:true (see
     eas-build.yml), so nothing is marked "latest" and the plain badge renders
     "no releases or repo not found". Same reason the links above point at /releases
     rather than /releases/latest, which 302s to the list anyway. -->
<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="AGPL-3.0 license" /></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="Beta" />
  <a href="https://github.com/Cawlumm/lyftr"><img src="https://img.shields.io/github/stars/Cawlumm/lyftr?style=flat&color=f0a830" alt="GitHub stars" /></a>
  <a href="https://selfh.st/weekly/2026-04-24/"><img src="https://img.shields.io/badge/Featured%20in-selfh.st-6366f1" alt="Featured in selfh.st" /></a>
  <a href="https://github.com/Cawlumm/lyftr/releases"><img src="https://img.shields.io/github/v/release/Cawlumm/lyftr?include_prereleases&label=Android&logo=android&logoColor=white&color=3ddc84" alt="Android APK" /></a>
  <img src="https://img.shields.io/badge/iOS-planned-black?logo=apple&logoColor=white" alt="iOS planned" />
</p>

---

## What is Lyftr?

A workout tracker you run yourself. Log sessions from reusable programs, follow a guided Gym Mode
with a rest timer, and keep nutrition and bodyweight next to your training. Everything you log
lives in a single SQLite file on your server.

No subscription, no cloud account. The database is already yours, and Settings can export it all as JSON or your workouts as a CSV with one row per set.
Settings can also import workout history from a CSV with one row per set. It takes in workouts only, and the JSON export cannot be loaded back in yet.

A new account answers three questions and gets a first plan to start from.

<p align="center">
  <img src="docs/media/tour-desktop.gif" alt="A 14-second tour of Lyftr in a desktop browser: the dashboard and its charts, a push/pull/legs program, logging a set in Gym Mode with the rest timer counting down, the nutrition diary, and the bodyweight trend chart" width="100%" />
</p>

## Features

| | |
|---|---|
| **Workouts** | Exercise library of 800+ exercises with photos and instructions, from [open-exercise-db](https://github.com/Cawlumm/open-exercise-db), a program builder, your own exercises, and set-by-set logging with supersets, cardio and timed sets, RPE and a rest timer. A workout finished without signal is saved on the phone and sent later |
| **Gym Mode** | One exercise at a time with large controls; a focused dialog on desktop, full screen on a phone |
| **Progress** | Personal bests and a weight-progression chart per exercise, a muscle diagram, and a dashboard with volume trend, muscle balance and a 12-week consistency heatmap |
| **Nutrition** | Calories and macros against your own targets, food search and barcode scanning (via Open Food Facts), macro trends |
| **Weight** | Bodyweight log with a trend chart, in lbs or kg |
| **Everywhere** | One app: a sidebar layout on desktop, a tab bar on phones, and an Android build. Light and dark themes, English and Spanish |
| **Yours** | Self-hosted with Docker on amd64, arm64 or armv7. One SQLite file, and registration you can leave open, limit to the first user, or close |

## Quick start

No clone, no build, just Docker. Two downloads, one edit and two commands:

```bash
curl -o docker-compose.yml https://raw.githubusercontent.com/Cawlumm/lyftr/main/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/Cawlumm/lyftr/main/.env.example
# set JWT_SECRET in .env to a long random string (openssl rand -hex 32), then:
docker compose pull && docker compose up -d
```

Open `http://localhost` and create your account. The compose file defaults to
`REGISTRATION=first-user`: your signup claims the instance and everyone after is refused. Read
[locking down registration](https://lyftr-app.pages.dev/configuration/#locking-down-registration)
to move to `closed` once you have signed up.

### Portainer

In Portainer, open **Settings > App Templates**, set the URL to

```
https://raw.githubusercontent.com/Cawlumm/lyftr/main/deploy/portainer/templates.json
```

and save. **Lyftr** then appears under **App Templates**: fill in a JWT secret and deploy. The
stack ([`deploy/portainer/docker-compose.yml`](deploy/portainer/docker-compose.yml)) keeps its
data in the `lyftr-data` volume, publishes the web app on port 8080, starts with registration
limited to the first user, and pulls the `stable` image tag, which follows releases.

The [docs](https://lyftr-app.pages.dev) cover the rest:
[configuration](https://lyftr-app.pages.dev/configuration/),
[HTTPS and reverse proxies](https://lyftr-app.pages.dev/https/),
[backups and updates](https://lyftr-app.pages.dev/backups/),
[the Android app](https://lyftr-app.pages.dev/mobile/) and
[troubleshooting](https://lyftr-app.pages.dev/troubleshooting/).

## Try it

- **Live demo**: [lyftr-demo.fly.dev](https://lyftr-demo.fly.dev). One tap signs you in, or use
  `demo@lyftr.local` / `password123`. It resets hourly. That account exists only on the demo;
  your own install has no default login.
- **Android**: [download the APK](https://github.com/Cawlumm/lyftr/releases) from the newest
  release and point it at your server ([mobile docs](https://lyftr-app.pages.dev/mobile/)).
- **iOS**: planned, and blocked on an Apple Developer account rather than on the code (see
  [Support](#support)).

## Status

Beta. Lyftr is actively built and every release is published as a prerelease, so expect rough
edges and frequent updates. Back up `data/lyftr.db` before you upgrade
([how](https://lyftr-app.pages.dev/backups/)). The software equivalent of going to the gym for
the first time.

## Tech stack

Go · Gin · SQLite for the API. One Expo / React Native app in TypeScript with NativeWind, exported
to the web through react-native-web and served by nginx. Astro · Starlight for the docs. Docker
Compose to run it.

The exercise catalog comes from [open-exercise-db](https://github.com/Cawlumm/open-exercise-db),
a sister project: a community-maintained exercise database. Its photos and instruction texts are not
known to be free to reuse; its README says what is.
Each Lyftr install keeps a local copy, synced daily from its static snapshot.

## Translations

Lyftr ships in English and Spanish. Help translate it into your language: see
[CONTRIBUTING.md](CONTRIBUTING.md#translations).

## Contributing

Bug reports, feature requests, translations, and PRs are welcome. Open an issue before large
changes. Start with [CONTRIBUTING.md](CONTRIBUTING.md) for setup and conventions, and
[docs/TESTING.md](docs/TESTING.md) for how the test suite is organised.

A wrong or missing exercise is fixed in
[open-exercise-db](https://github.com/Cawlumm/open-exercise-db/issues/new/choose), so the fix
reaches every app that uses it.

## Support

Lyftr is free and open source under the AGPL-3.0 license. Run it on your own hardware, no subscription.

The most useful things you can do are free: file a reproducible bug report, fix a doc page that was
wrong, or tell another self-hoster it exists.

If you'd rather help with the running costs, sponsorship covers the demo server (~$4/month) and the
developer accounts Lyftr needs to reach more platforms. The iOS app is blocked on a $99/year Apple
Developer account, not on the code.

[Sponsor on GitHub](https://github.com/sponsors/Cawlumm) · [All the ways to help](https://lyftr-app.pages.dev/support/)

## License

[AGPL-3.0 or later](LICENSE), with a permission for app stores ([NOTICE.md](NOTICE.md)). Running
Lyftr on your own server is free, and versions released under MIT stay MIT.

The name, logo, mascot and artwork are not part of the code licence. [BRAND.md](BRAND.md) says what
you can do with them without asking.
