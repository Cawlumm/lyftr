<p align="center">
  <img src="docs/banner.png" alt="The workout app that’s fun to come back to. The word lyftr beside the kettlebell mascot holding a loaded barbell" width="100%" />
</p>

<h3 align="center">The workout app that’s fun to come back to.</h3>

<p align="center">
  Finish a set and a plate slides onto your bar. All your numbers are there when you want them.
</p>

<p align="center">
  <img src="docs/media/tour-phone.gif" alt="A tour of Lyftr on a phone: four squat sets put four plates on the bar, the kettlebell lifts on the finish page, the week fills, then workout history, the squat’s best set, the food diary and progress" width="320" />
</p>

<p align="center">
  <a href="https://lyftr-demo.fly.dev/login"><b>Try the demo</b></a> ·
  <a href="#run-it-yourself"><b>Run it yourself</b></a> ·
  <a href="https://lyftr-app.pages.dev">Docs</a> ·
  <a href="https://github.com/Cawlumm/lyftr/releases/latest">Android APK</a> ·
  <a href="https://discord.gg/hfFWsrebQA">Discord</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="AGPL-3.0 license" /></a>
  <a href="https://github.com/Cawlumm/lyftr/releases/latest"><img src="https://img.shields.io/github/v/release/Cawlumm/lyftr?label=release&color=1f9fb8" alt="Latest release" /></a>
  <a href="https://github.com/Cawlumm/lyftr"><img src="https://img.shields.io/github/stars/Cawlumm/lyftr?style=flat&color=f0a830" alt="GitHub stars" /></a>
  <a href="https://selfh.st/weekly/2026-04-24/"><img src="https://img.shields.io/badge/Featured%20in-selfh.st-6366f1" alt="Featured in selfh.st" /></a>
</p>

---

Lyftr is a workout tracker for lifting, with food and body weight in the same place. You run it on
your own server, and use it in the browser or in the Android app.

**Try the demo**: [lyftr-demo.fly.dev](https://lyftr-demo.fly.dev/login), one tap on “Try demo
account”. It holds made-up sample data and resets every hour.

## Run it yourself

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

### Coming from a beta

[Back up](https://lyftr-app.pages.dev/backups/) first: the database is upgraded at startup and there
is no way back except your copy. Then `docker compose pull && docker compose up -d`. The first start
also fetches the exercise catalog once more.

## What it is like

<table>
  <tr>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/home-phone-dark.webp" /><img src="docs/media/screens/home-phone-light.webp" alt="Home: today’s workout and a week that fills up with plates" width="100%" /></picture><br />The week</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/workout-phone-dark.webp" /><img src="docs/media/screens/workout-phone-light.webp" alt="A workout: two plates on the bar, weight and reps on the next plate, the rest timer" width="100%" /></picture><br />A set</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/finish-phone-dark.webp" /><img src="docs/media/screens/finish-phone-light.webp" alt="The finish page: the kettlebell lifts, with sets, minutes, new bests and the week" width="100%" /></picture><br />Done</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/progress-phone-dark.webp" /><img src="docs/media/screens/progress-phone-light.webp" alt="Progress: the latest set of four lifts, drawn on a rack" width="100%" /></picture><br />Progress</td>
  </tr>
</table>

- **One tap a set.** The weight and reps you are about to lift are on one big plate. Tap, and it
  slides onto your bar. Would you rather see every set at once? Switch to a list.
- **Your week fills up.** A plate for every working set, on the day you did it.
- **Easy to start.** A new account answers three questions, each of which you can skip, and gets a
  first plan.
- **No signal?** A workout you finish is kept on the phone and sent later.

## The numbers, when you want them

<table>
  <tr>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/history-phone-dark.webp" /><img src="docs/media/screens/history-phone-light.webp" alt="Workout history, each workout drawn as a bar with its plates" width="100%" /></picture><br />History</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/exercise-phone-dark.webp" /><img src="docs/media/screens/exercise-phone-light.webp" alt="Barbell Squat: the best set and every time it was done" width="100%" /></picture><br />One exercise</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/food-phone-dark.webp" /><img src="docs/media/screens/food-phone-light.webp" alt="A day of food by meal, with calories left" width="100%" /></picture><br />Food</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/weight-phone-dark.webp" /><img src="docs/media/screens/weight-phone-light.webp" alt="Body weight with its 7-day average" width="100%" /></picture><br />Body weight</td>
  </tr>
</table>

- Last time’s weight and reps beside the set you are on, a mark when you beat your best, and new
  targets when you are ready for more
- Your own programs, supersets, cardio and timed sets, RPE, a rest timer, warm-up sets, and swapping
  an exercise in the middle of a workout
- Over 800 exercises with pictures and instructions from
  [open-exercise-db](https://github.com/Cawlumm/open-exercise-db), and your own beside them
- History with a calendar, every time you did an exercise, and past workouts logged afterwards
- Food by meal with your own targets, search and barcode scanning through Open Food Facts, and what
  you usually eat one tap away. Or turn food off
- Body weight with a 7-day average, in lb or kg

<table>
  <tr>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/program-phone-dark.webp" /><img src="docs/media/screens/program-phone-light.webp" alt="A four-day program with the rounds done so far" width="100%" /></picture><br />A program</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/year-phone-dark.webp" /><img src="docs/media/screens/year-phone-light.webp" alt="The first card of the year in review" width="100%" /></picture><br />Your year</td>
  </tr>
</table>

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/progress-desktop-dark.webp" /><img src="docs/media/screens/progress-desktop-light.webp" alt="Progress on a computer: the four lifts on a rack beside everything lifted in four weeks, stacked as plates" width="100%" /></picture>

Also: the plates your gym really has, light and dark, a wide layout for a computer, English and
Spanish, and a year in review you can share as a picture.

## Yours

- Everything you log is in one SQLite file on your server.
- Settings exports all of it as JSON, or your workouts as a CSV with one row per set. It imports
  workouts from a CSV with one row per set. The JSON export cannot be loaded back in yet.
- Runs with Docker on amd64, arm64 and armv7. Registration can be open, limited to the first user,
  or closed.
- Running your own server costs nothing and needs no subscription. Everything in Lyftr today is
  free and stays free.

## Where it runs today

| | |
|---|---|
| Browser | Yes, served by your server |
| Android | An APK from the [latest release](https://github.com/Cawlumm/lyftr/releases/latest), installed by hand ([mobile docs](https://lyftr-app.pages.dev/mobile/)) |
| iPhone | In the browser |
| App stores | Planned |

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

Lyftr is free and open source under the AGPL-3.0 license.

The most useful things you can do are free: file a reproducible bug report, fix a doc page that was
wrong, or tell another self-hoster it exists.

If you'd rather help with the running costs, sponsorship covers the demo server and the developer
accounts Lyftr needs to reach the app stores.

[Sponsor on GitHub](https://github.com/sponsors/Cawlumm) · [All the ways to help](https://lyftr-app.pages.dev/support/)

## License

[AGPL-3.0 or later](LICENSE), with a permission for app stores ([NOTICE.md](NOTICE.md)). Running
Lyftr on your own server is free, and versions released under MIT stay MIT.

The name, logo, mascot and artwork are not part of the code licence. [BRAND.md](BRAND.md) says what
you can do with them without asking.
