---
title: Privacy policy
description: What the Lyftr app and website do with your data. Short version, you run the server, so your data stays on it.
---

Effective 23 December 2026.

Lyftr is self-hosted. You, or whoever runs your server, hold your data. The Lyftr project does
not run a server that receives it.

## Who runs what

- **The app and the web app** talk only to the server address you enter. There is no Lyftr
  account service and no Lyftr cloud.
- **Your server's operator** (usually you) controls everything stored on it. If someone else
  runs your server, read their rules too, because they can see your data.
- **The Lyftr project** publishes the code and this website. It receives no data from the app
  or from your server.
- **The public demo** at `lyftr-demo.fly.dev` is the one Lyftr server the project runs. See
  [the demo](#the-public-demo).

## What the app sends to your server

When you use the app, it sends this to the server you chose:

- Your email address and password (the server stores a hash of the password), and an optional
  display name.
- Workouts, programs, sets, reps and weights.
- Body weight and food diary entries, if you log them.
- Notes, custom exercises and saved foods, and the pictures you attach to a custom exercise.
- Searches in the food database. Your server forwards a food search or a scanned barcode to
  [Open Food Facts](https://world.openfoodfacts.org), a public database, and shows you the result.
- Your answers when you first set up an account, if you give them: your goal, how many days a
  week you train, your experience and the equipment you have.
- Workout history files you choose to import.
- Your settings: units, time zone and targets. Your language is stored on the device and sent
  with requests that return names (exercises, workouts, programs, food search), so the server
  can answer in it.

It is used to run the app for you. It is not sold or shared, and nothing in the app is for
advertising. The server is where it is kept.

## What other services see

- **Exercise pictures.** The small pictures in lists come from your own server, which downloads
  each one from GitHub Pages once and keeps a small copy. The full pictures, such as on an
  exercise's page and in How to, load from GitHub Pages (`cawlumm.github.io/open-exercise-db`)
  straight to your phone or browser. So does a list picture your server cannot give. Like any web
  request, that tells GitHub your IP address, the time and the image you asked for. No Lyftr
  account or log data is in the request.
  Servers older than v0.1.0-beta.12 load them from the project's exercise-database service on
  Google Cloud Run instead, which sees the same things. It is being retired.
- **Exercise catalog.** Your server downloads the exercise catalog from GitHub
  (`cawlumm.github.io`, falling back to `raw.githubusercontent.com`). GitHub sees your server's
  IP address and nothing about you.
- **Food pictures** load from Open Food Facts (`images.openfoodfacts.org`) when a food has
  one. Same thing: your IP address and the picture requested.
- **Camera and photos.** The camera and your photo library are used only to attach a picture
  to an exercise you create, and to scan food barcodes. A picture you attach is sent to your own
  server, nothing else. Camera frames are processed on your device and are not stored or
  uploaded. On Android the barcode scanner is built on Google ML Kit, which
  Google says can send diagnostic data and a per-installation identifier to Google while it
  runs. See Google's
  [ML Kit data disclosure](https://developers.google.com/ml-kit/android-data-disclosure).
  Declining the camera permission turns off scanning and taking a picture; you can still choose
  one from your photos.
- **Barcode scanner (web app).** In some browsers the scanner downloads its decoder from the
  jsDelivr CDN, which sees your IP address. Camera frames stay in your browser.
- **Nothing else.** The app has no analytics, advertising or crash-reporting SDK, and the
  project does not track you.

## Security

Use an `https://` server address. The app also accepts `http://` so it works on a home network,
and the Android app says in
Settings when a connection is not encrypted. Over plain HTTP, anyone on the network
can read your traffic. See [HTTPS & Reverse Proxy](../https/).

## Keeping and deleting your data

Your data stays on the server until you delete it. You can delete your account and everything
in it at any time. The steps are below and on [Delete your account](../delete-account/).

## Delete your account and data

- **In the app or the web app:** Settings → Delete account, then enter your password. The
  server removes your account, your workouts, programs, food and weight logs, notes, saved
  foods and uploaded pictures straight away. It cannot be undone.
- **On your own server:** the operator can run `lyftr-api delete-account <email>` (see
  [Delete your account](../delete-account/)).
- **If you cannot sign in,** ask the operator of your server. For the public demo, see below.

## The public demo

The project runs a demo server at `https://lyftr-demo.fly.dev`, hosted on Fly.io. It exists to
let people try Lyftr and to let app reviewers sign in. It is reset to its sample data every
hour, so anything you add is erased at the top of the hour. Do not put real personal data in it. Like any host, Fly.io sees the connections made to it.
Its shared demo account cannot be deleted.

## Children

Lyftr is not directed at children. It is meant for people 18 and over.

## Changes and contact

If this policy changes, the new version goes on this page with a new effective date.

Questions or requests: [open an issue on GitHub](https://github.com/Cawlumm/lyftr/issues/new/choose).
The code is public, so you can check any claim here at
[github.com/Cawlumm/lyftr](https://github.com/Cawlumm/lyftr).
