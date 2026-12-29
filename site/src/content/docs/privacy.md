---
title: Privacy policy
description: What the Lyftr app, our server and this website do with your data.
---

Effective 28 December 2026.

There are two ways to use Lyftr, and your data is in a different place in each:

- **On your own server.** You, or whoever runs it, hold your data. We do not receive it.
- **With an account on our server.** We store what you log, to back it up and bring it to your
  phones. See [Accounts on our server](#accounts-on-our-server).

In both: no ads, no selling of data, no trackers.

## Who runs what

- **The app and the web app** talk to the server you choose, and to the services named under
  [What other services see](#what-other-services-see).
- **Your server's operator** (usually you) controls everything stored on it. If someone else
  runs your server, read their rules too, because they can see your data.
- **The Lyftr project** is one developer. It publishes the code and this website, and runs two
  servers: the one for accounts below, and [the public demo](#the-public-demo) at
  `lyftr-demo.fly.dev`. It receives nothing from your own server.

## Accounts on our server

This part is for people who made an account at `account.yellowstapler.com`. Carter Lumm in
South Carolina, United States, one developer and not a company, is responsible for it. Write to
**hello@yellowstapler.com**. The [Terms of use](/terms/) are for these accounts too.

You must be 18 or older to have an account.

**What we store:**

| What | Why |
|---|---|
| Your email address and when you joined | To run your account |
| Your password. Google's sign-in service keeps it only in a scrambled form, never as you typed it | To check it is you |
| If you sign in with Google: your ID there and the email address Google gives us | To sign you in |
| Workouts, programs, your own exercises and notes | To back them up and bring them to your phones |
| Food diary, saved foods and body weight | The same |
| Settings and your first answers, such as your goal and training days | The same |
| Sign-in records and limits on wrong tries | To keep others out |
| Technical logs: IP address, time and kind of request | To fix faults and stop abuse |

What you log can say something about your health. Make an account on our server only if you agree
that we store it. You can take that back at any time by deleting the account.

**Where it is.** On Google Cloud in the United States. If you live in another country, your data goes
there. It is encrypted on its way and on Google's disks. It is not end-to-end encrypted: we, and
Google as our host, could technically read it. We look only to fix a fault, to help when you ask, to
stop abuse, or when the law forces us.

**Who else gets something:**

- **Google** stores the data for us and checks sign-ins (Google Cloud and Firebase).
- **Resend** gets your email address and the message when you ask for a new password.
- **Open Food Facts** gets the words you search or the barcode you scan, straight from your phone. It
  sees your IP address, not your account.
- **Your phone's own backup**, by Apple or Google, can hold a copy of what is on your phone. You
  control that in your phone's settings.
- **Authorities**, only when the law requires it.

**How long we keep it:**

| What | How long |
|---|---|
| Your account and what you log | Until you delete the account |
| An entry you change or delete | The old version can stay until a later clean-up, or until you delete the account |
| Sign-in records and limits on wrong tries | Up to 30 days. After that, clearing them can take one more day |
| Technical logs | 30 days |
| Backup copies | 14 days |

**Take a copy:** Settings → Account → **Export and restore**. The file holds what you logged. For your
account details, write to us.

**Delete it:** Settings → Account → **Delete account**. You confirm with your password, or with Google
if you sign in with Google. This also clears that phone. Another phone you signed in on can still hold
a copy.

The account leaves our database straight away and our backups after 14 days. Google can need
[about 180 days](https://cloud.google.com/docs/security/deletion) to clear its own systems. Signing out deletes nothing.

**Ask us:** you can ask what we have about you, get a copy, correct it or delete it, wherever you
live. Write to **hello@yellowstapler.com**. We check that it is you and answer within one month. If
somebody gets at your data without permission, we tell you by email without needless delay.

## What the app sends to your own server

When you use the app with your own server, it sends this there:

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

Your data stays on your own server until you delete it. You can delete your account and everything
in it at any time. The steps are below and on [Delete your account](../delete-account/).

## Delete your account and data

- **On your own server, in the app or the web app:** Settings → Delete account, then enter your password. The
  server removes your account, your workouts, programs, food and weight logs, notes, saved
  foods and uploaded pictures straight away. It cannot be undone.
- **On your own server, by the operator:** run `lyftr-api delete-account <email>` (see
  [Delete your account](../delete-account/)).
- **If you cannot sign in,** ask the operator of your server. For an account on our server, write to
  hello@yellowstapler.com. For the public demo, see below.

## The public demo

The project runs a demo server at `https://lyftr-demo.fly.dev`, hosted on Fly.io. It exists to
let people try Lyftr and to let app reviewers sign in. It is reset to its sample data every
hour, so anything you add is erased at the top of the hour. Do not put real personal data in it. Like any host, Fly.io sees the connections made to it.
Its shared demo account cannot be deleted.

## Children

Lyftr is not directed at children. It is meant for people 18 and over.

## Changes and contact

If this policy changes, the new version goes on this page with a new effective date. If a change
matters for people with an account on our server, we also write to them by email before it starts.

Questions about your data: **hello@yellowstapler.com**. Do not put personal things in a public issue.
The code is public, so you can check any claim here at
[github.com/Cawlumm/lyftr](https://github.com/Cawlumm/lyftr).
