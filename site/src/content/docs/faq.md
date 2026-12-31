---
title: FAQ
description: Common questions about self-hosting Lyftr, the open-source, self-hosted workout tracker.
---

## Is Lyftr really free?

Yes, on your own server. It is open source under the **AGPL-3.0 license**, costs nothing and needs
no subscription.

## What does the AGPL mean for me?

If you run Lyftr on your own server, nothing. It is free, and you can change it however you like. If
you let other people use a version you changed, you have to offer them its source. Versions released
under the earlier MIT license stay MIT. The name and artwork have their own short page,
[BRAND.md](https://github.com/Cawlumm/lyftr/blob/main/BRAND.md).

## How is it different from other workout trackers?

Your data stays on a server you run, in one folder you can copy. It is one app for workouts, food and
body weight, and installing it takes two files and Docker Compose. It runs on a $5 VPS or a
Raspberry Pi.

## Where is my data stored?

In one `data` folder on your server. Backing up is copying that folder while the server is [stopped for a moment](/backups/).

Your logs never leave it. The server does talk to two outside services, and only for public data:
it downloads the exercise catalog from open-exercise-db, and when you search for a food or scan a
barcode it sends that search or barcode to [Open Food Facts](https://world.openfoodfacts.org).
Your browser or phone loads the full exercise photos from open-exercise-db and food photos from
Open Food Facts directly; the small list pictures come from your own server.

## Do I need an API key or account for the exercise library?

No. Your server downloads the whole open-exercise-db
catalog (800+ exercises, with Spanish translations) on first startup and refreshes it every day. No
key, no setup. See [Exercise Library](../exercise-library/).

## Which languages does Lyftr support?

English and Spanish, in the app and in the exercise library. More are welcome. To add one, open a
pull request: see [Translations](https://github.com/Cawlumm/lyftr/blob/main/CONTRIBUTING.md#translations).

## Which platforms are supported?

The web app, in any current browser on a computer or a phone, and Android (side-load APK). Both
are the same app, so features match. On an iPhone, use the web app: there is no iPhone app yet. Apps
in the stores are planned. The server
images are built for amd64, arm64 and armv7, so it runs on a Raspberry Pi, a VPS, a Synology NAS,
Proxmox, and local Mac/Linux/Windows.

## Can I export my data? Can I import from another app?

You can export. In the app, **Settings → Take everything out** gives you everything as JSON (workouts,
programs, weight, food, settings) or your workouts as a CSV with one row per set. The JSON
is the exact copy of your data; the CSV is lossy (workouts only, durations rounded to the minute).
Exercise photos are not included. You can also
[export from the server](/backups/#export-your-data). Your data is also the SQLite file
itself, which you can open with any SQLite tool.

You can import workout history. **Settings → Bring workouts in** takes a CSV
with one row per set, up to 20 MB: Lyftr's own workout export, and files laid out the same way. You
see what will be added before anything is saved, and workouts already in Lyftr are skipped. It takes
in workouts only. A server can also read your JSON export back in through the API
(`POST /api/v1/restore`), but there is no button for it yet. See
[Export your data](/backups/#export-your-data).

## How do I get help?

Open an issue on [GitHub](https://github.com/Cawlumm/lyftr) or join the
[Discord](https://discord.gg/hfFWsrebQA).
