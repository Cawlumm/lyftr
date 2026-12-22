---
title: FAQ
description: Common questions about self-hosting Lyftr, the open-source, self-hosted workout tracker.
---

## Is Lyftr really free?

Yes. Lyftr is open source under the **AGPL-3.0 license**. No subscription, no paywalled features, no
"your export is a Pro feature." You run it yourself.

## What does the AGPL mean for me?

If you run Lyftr on your own server, nothing. It is free, and you can change it however you like. If
you let other people use a version you changed, you have to offer them its source. Versions released
under the earlier MIT license stay MIT. The name and artwork have their own short page,
[BRAND.md](https://github.com/Cawlumm/lyftr/blob/main/BRAND.md).

## How is it different from other workout trackers?

- **Cloud subscription apps** — often polished, but your data lives on someone else's server and
  features tend to drift behind a paywall.
- **Other open-source or self-hosted trackers** — you own your data there too. Lyftr's focus is a
  modern, mobile-first UI and a deploy that is two files and Docker Compose.

Lyftr is for people who want a modern, mobile-first workout tracker they **fully own** and can run
on a $5 VPS or a Raspberry Pi.

## Where is my data stored?

In a single SQLite file on your server. Backing up is copying that one file.

Your logs never leave it. The server does talk to two outside services, and only for public data:
it downloads the exercise catalog from open-exercise-db, and when you search for a food or scan a
barcode it sends that search or barcode to [Open Food Facts](https://world.openfoodfacts.org).
Your browser or phone loads exercise photos from open-exercise-db and food photos from Open
Food Facts directly.

## Do I need an API key or account for the exercise library?

No. Your server downloads the whole open-exercise-db
catalog (800+ exercises, with Spanish translations) on first startup and refreshes it every day. No
key, no setup. See [Exercise Library](../exercise-library/).

## Which languages does Lyftr support?

English and Spanish, in the app and in the exercise library. More are welcome. To add one, open a
pull request: see [Translations](https://github.com/Cawlumm/lyftr#translations).

## Which platforms are supported?

The web app, in any current browser on a desktop or a phone, and Android (side-load APK). Both
are the same app, so features match. iOS is planned via TestFlight / the App Store. The server
images are built for amd64, arm64 and armv7, so it runs on a Raspberry Pi, a VPS, a Synology NAS,
Proxmox, and local Mac/Linux/Windows.

## Can I export my data? Can I import from another app?

You can export. In the app, **Settings > Import & export** gives you everything as JSON (workouts,
programs, weight, food, settings) or your workouts as a CSV with one row per set. The JSON
is the exact copy of your data; the CSV is lossy (workouts only, durations rounded to the minute).
Exercise photos are not included. On the server,
`lyftr-api export --email you@example.com` writes the same files. Your data is also the SQLite file
itself, which you can open with any SQLite tool.

You can import workout history. **Settings > Import & export > Import workouts (CSV)** takes a CSV
with one row per set, up to 20 MB: Lyftr's own workout export, and files laid out the same way. You
see what will be added before anything is saved, and workouts already in Lyftr are skipped. It takes
in workouts only. Putting your own JSON export back in is not there yet, so programs, weight, food
and settings cannot be imported.

## How do I get help?

Open an issue on [GitHub](https://github.com/Cawlumm/lyftr) or join the
[Discord](https://discord.gg/hfFWsrebQA).
