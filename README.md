<p align="center">
  <img src="docs/banner.png" alt="The workout app that’s fun to come back to. The word lyftr beside the kettlebell mascot holding a loaded barbell" width="100%" />
</p>

<p align="center">
  Finish a set and a plate slides onto your bar. All your numbers are there when you want them.
</p>

<p align="center">
  <a href="https://lyftr-demo.fly.dev/login"><img src="https://img.shields.io/badge/Try_the_demo-1f9fb8?style=for-the-badge" alt="Try the demo" height="38" /></a>
  <a href="#run-it-yourself"><img src="https://img.shields.io/badge/Run_it_yourself-1B2A4A?style=for-the-badge" alt="Run it yourself" height="38" /></a>
  <a href="https://github.com/Cawlumm/lyftr/releases/latest"><img src="https://img.shields.io/badge/Android_APK-1B2A4A?style=for-the-badge" alt="Download the Android APK" height="38" /></a>
</p>

<p align="center">
  <a href="https://github.com/Cawlumm/lyftr/releases/latest"><img src="https://img.shields.io/github/v/release/Cawlumm/lyftr?label=release&color=1f9fb8" alt="Latest release" /></a>
  <a href="https://github.com/Cawlumm/lyftr"><img src="https://img.shields.io/github/stars/Cawlumm/lyftr?style=flat&color=f0a830" alt="GitHub stars" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="AGPL-3.0 license" /></a>
  <a href="https://selfh.st/weekly/2026-04-24/"><img src="https://img.shields.io/badge/Featured%20in-selfh.st-6366f1" alt="Featured in selfh.st" /></a>
</p>

<p align="center">
  <a href="https://lyftr-app.pages.dev">Docs</a> ·
  <a href="https://discord.gg/hfFWsrebQA">Discord</a> ·
  <a href="#whats-next">What’s next</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <img src="docs/media/tour-phone.gif" alt="A tour of Lyftr on a phone: four squat sets put four plates on the bar, the kettlebell lifts on the finish page, the week fills, then workout history, the squat’s best set, the food diary and progress" width="320" />
</p>

## Why Lyftr

Most workout trackers feel like a spreadsheet. Lyftr shows you one plate and one button. The
spreadsheet is still there, one tap deeper.

It keeps your lifting, food and body weight in one file on your own server. It is open source, and
everything in it today is free and stays free.

## Features

<table>
  <tr>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/home-phone-dark.webp" /><img src="docs/media/screens/home-phone-light.webp" alt="Home: today’s workout and a week that fills up with plates" width="100%" /></picture><br />Your week</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/workout-phone-dark.webp" /><img src="docs/media/screens/workout-phone-light.webp" alt="A workout: two plates on the bar, weight and reps on the next plate, the rest timer" width="100%" /></picture><br />A set</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/finish-phone-dark.webp" /><img src="docs/media/screens/finish-phone-light.webp" alt="The finish page: the kettlebell lifts, with sets, minutes, new bests and the week" width="100%" /></picture><br />Done</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/progress-phone-dark.webp" /><img src="docs/media/screens/progress-phone-light.webp" alt="Progress: the latest set of four lifts, drawn on a rack" width="100%" /></picture><br />Progress</td>
  </tr>
  <tr>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/history-phone-dark.webp" /><img src="docs/media/screens/history-phone-light.webp" alt="Workout history, each workout drawn as a bar with its plates" width="100%" /></picture><br />History</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/exercise-phone-dark.webp" /><img src="docs/media/screens/exercise-phone-light.webp" alt="Barbell Squat: the best set and every time it was done" width="100%" /></picture><br />One exercise</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/food-phone-dark.webp" /><img src="docs/media/screens/food-phone-light.webp" alt="A day of food by meal, with calories left" width="100%" /></picture><br />Food</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/weight-phone-dark.webp" /><img src="docs/media/screens/weight-phone-light.webp" alt="Body weight with its 7-day average" width="100%" /></picture><br />Body weight</td>
  </tr>
</table>

- **Workouts:** one tap a set, last time’s numbers beside it, rest timer, supersets, warm-ups, cardio
  and timed sets, RPE, and swapping an exercise halfway through
- **Plans:** three questions make a first plan, or build your own. New targets when you are ready for more
- **Exercises:** over 800 with pictures and instructions, your own beside them, and the full history of each
- **Food:** meals against your own targets, search and barcode scanning, or no food at all
- **Progress:** bests, trends, body weight with a 7-day average, and a year in review to share
- **Everywhere:** phone and computer, light and dark, lb and kg, English and Spanish. A finished
  workout waits on the phone until there is signal
- **Yours:** export everything as JSON or CSV, import workouts from a CSV

## Run it yourself

You need Docker (amd64, arm64 or armv7; a Raspberry Pi 4 will do).

```bash
curl -o docker-compose.yml https://raw.githubusercontent.com/Cawlumm/lyftr/main/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/Cawlumm/lyftr/main/.env.example
# set JWT_SECRET in .env to a long random string (openssl rand -hex 32), then:
docker compose pull && docker compose up -d
```

Open `http://localhost` and create your account. The first account claims the server; everyone after
is refused until you [say otherwise](https://lyftr-app.pages.dev/configuration/#locking-down-registration).

Next: [HTTPS](https://lyftr-app.pages.dev/https/) ·
[backups and updates](https://lyftr-app.pages.dev/backups/) ·
[settings](https://lyftr-app.pages.dev/configuration/) ·
[the Android app](https://lyftr-app.pages.dev/mobile/) ·
[troubleshooting](https://lyftr-app.pages.dev/troubleshooting/)

**Coming from a beta?** [Back up](https://lyftr-app.pages.dev/backups/) first. The database is upgraded
at startup and only moves forward.

<details>
<summary><b>Portainer</b></summary>

In Portainer, open **Settings > App Templates**, set the URL to

```
https://raw.githubusercontent.com/Cawlumm/lyftr/main/deploy/portainer/templates.json
```

and save. **Lyftr** then appears under **App Templates**: fill in a JWT secret and deploy. The
stack ([`deploy/portainer/docker-compose.yml`](deploy/portainer/docker-compose.yml)) keeps its
data in the `lyftr-data` volume, publishes the web app on port 8080, starts with registration
limited to the first user, and pulls the `stable` image tag, which follows releases.

</details>

## What’s next

- [x] The redesign: every set is a plate
- [ ] Lyftr on its own on your phone, without a server or an account
- [ ] App Store and Google Play. Until then an iPhone uses the browser, and Android the
  [APK](https://github.com/Cawlumm/lyftr/releases/latest)

## Contributing

Bug reports, ideas, [translations](CONTRIBUTING.md#translations) and pull requests are welcome. Start
with [CONTRIBUTING.md](CONTRIBUTING.md), and open an issue before a large change. A wrong or missing
exercise is fixed in [open-exercise-db](https://github.com/Cawlumm/open-exercise-db/issues/new/choose),
the catalog Lyftr reads; its README says which photos and texts may be reused.

Built with Go and SQLite, and one Expo / React Native app for phone and web.

## Support

A good bug report or telling a friend helps most.
[Sponsoring](https://github.com/sponsors/Cawlumm) pays for the demo server and the developer accounts
the app stores ask for. [More ways to help](https://lyftr-app.pages.dev/support/).

## License

[AGPL-3.0 or later](LICENSE), with a permission for app stores ([NOTICE.md](NOTICE.md)). Versions
released under MIT stay MIT. The name, logo, mascot and artwork are not part of it: see
[BRAND.md](BRAND.md).
