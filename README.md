<p align="center">
  <img src="docs/banner.webp" alt="Lyftr. The workout app that’s fun to come back to. The kettlebell mascot holds a loaded barbell" width="100%" />
</p>

<p align="center">
  An open-source workout and food tracker for your phone and computer, on your own server.<br />
  Finish a set and a plate slides onto your bar.
</p>

<p align="center">
  <a href="https://lyftr-demo.fly.dev/login"><b>Try the demo</b></a> ·
  <a href="#install">Install</a> ·
  <a href="https://github.com/Cawlumm/lyftr/releases/latest">Android app</a> ·
  <a href="https://lyftr-app.pages.dev">Docs</a> ·
  <a href="https://discord.gg/hfFWsrebQA">Discord</a>
</p>

<p align="center">
  <a href="https://github.com/Cawlumm/lyftr/releases/latest"><img src="https://img.shields.io/github/v/release/Cawlumm/lyftr?label=release&color=1f9fb8" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-1f9fb8" alt="AGPL-3.0 license" /></a>
  <a href="https://github.com/Cawlumm/lyftr/stargazers"><img src="https://img.shields.io/github/stars/Cawlumm/lyftr?label=stars&color=1f9fb8" alt="Stars on GitHub" /></a>
</p>

<table>
  <tr>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/home-phone-dark.webp" /><img src="docs/media/screens/home-phone-light.webp" alt="Home: today’s workout and a week that fills up with plates" width="100%" /></picture><br />Your week</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/workout-phone-dark.webp" /><img src="docs/media/screens/workout-phone-light.webp" alt="A workout: two plates on the bar, weight and reps on the next plate, the rest timer" width="100%" /></picture><br />A set</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/progress-phone-dark.webp" /><img src="docs/media/screens/progress-phone-light.webp" alt="Progress: the latest set of four lifts, drawn on a rack" width="100%" /></picture><br />Progress</td>
    <td width="25%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/screens/food-phone-dark.webp" /><img src="docs/media/screens/food-phone-light.webp" alt="A day of food by meal, with calories left" width="100%" /></picture><br />Food</td>
  </tr>
</table>

## Features

- **Workouts:** one tap a set, with last time’s numbers beside it. Rest timer, supersets, warm-ups and cardio
- **Plans:** answer three questions for a first plan, or build your own
- **Exercises:** over 800 with pictures and instructions, and you can add your own
- **Food:** meals against your own targets, with search and barcode scanning. You can also turn it off
- **Progress:** personal bests, trends, body weight and a year in review
- **Your data:** one folder on your server. Export it all as JSON or CSV, import workouts from a CSV

Light and dark, lb and kg, English and Spanish. [See the tour](docs/media/tour-phone.mp4).

## Install

You need Docker. A Raspberry Pi 4 is enough.

```bash
curl -o docker-compose.yml https://raw.githubusercontent.com/Cawlumm/lyftr/main/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/Cawlumm/lyftr/main/.env.example
# set JWT_SECRET in .env to a long random string (openssl rand -hex 32), then:
docker compose pull && docker compose up -d
```

Open `http://localhost` and create your account. The first account claims the server; after that,
sign-up is closed until you [open it](https://lyftr-app.pages.dev/configuration/#locking-down-registration).

More in the docs: [HTTPS](https://lyftr-app.pages.dev/https/) ·
[backups and updates](https://lyftr-app.pages.dev/backups/) ·
[settings](https://lyftr-app.pages.dev/configuration/) ·
[phone app](https://lyftr-app.pages.dev/mobile/) ·
[Portainer](https://lyftr-app.pages.dev/self-hosting/#portainer) ·
[troubleshooting](https://lyftr-app.pages.dev/troubleshooting/)

**Coming from a beta?** [Back up](https://lyftr-app.pages.dev/backups/) first. The database is upgraded
at startup and only moves forward.

## What’s next

- App Store and Google Play. Until then, use the browser on an iPhone and the
  [APK](https://github.com/Cawlumm/lyftr/releases/latest) on Android
- Use Lyftr without running a server yourself

## Contributing

Do you like Lyftr? A star helps other people find it.

Bug reports, ideas, [translations](CONTRIBUTING.md#translations) and pull requests are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md). Exercises come from
[open-exercise-db](https://github.com/Cawlumm/open-exercise-db), so fix a wrong one there.

If you like Lyftr, tell a friend or [sponsor it](https://github.com/sponsors/Cawlumm).

## License

[AGPL-3.0 or later](LICENSE), with a permission for app stores ([NOTICE.md](NOTICE.md)). The name, logo,
mascot and artwork are not part of it: see [BRAND.md](BRAND.md).
