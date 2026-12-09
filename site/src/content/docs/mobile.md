---
title: Mobile App
description: Install the Lyftr Android app, point it at your self-hosted server, and track workouts from your phone.
---

Lyftr has a native mobile app so you can log workouts at the gym, straight from your phone —
talking to **your** server.

It is the same app your instance serves to browsers: one codebase builds the Android app and
the web app, so the screens, features and translations match. The difference is what the
phone allows a native app: it scans barcodes with the camera and keeps the screen on during
a workout whether or not your server has HTTPS, where a browser only allows either on an
`https://` page.

## Android

1. Download the latest signed APK from the
   [Releases](https://github.com/Cawlumm/lyftr/releases) page.
2. Open the `.apk` on your phone and allow **"install from unknown sources"** if prompted.
3. Launch Lyftr and enter your server URL when asked.

:::note[Side-loaded builds don't auto-update]
When a new release drops, download and install it over the old one, or let Obtainium do it
for you (next section).
:::

### Install with Obtainium

[Obtainium](https://obtainium.imranr.dev) installs apps straight from their GitHub releases and
tells you when a new one is out, so you get updates without a store.

1. Install Obtainium, then tap **Add app**.
2. Under **App source URL**, enter `https://github.com/Cawlumm/lyftr` and tap **Add**.
3. Lyftr is still in beta, and every release is marked as a prerelease. In the app's
   additional options, turn on **Include prereleases**, or Obtainium will find nothing.
4. Install it, and Obtainium keeps it current from then on.

The release asset is the signed APK, named like `lyftr-v0.1.0-beta.12.apk`.

Pick one source and stick with it. A Lyftr from Google Play is signed with a different key than
the GitHub APK, so neither can update the other. To switch, uninstall first and sign in again;
your data is on your server and is not lost.

## Pointing the app at your server

The app connects to your self-hosted instance, so it needs a URL it can actually reach.
**Use `https://`.** Everything below assumes that; plain HTTP is covered after, as the
exception it should be.

- **Point it at a real hostname over HTTPS** — see [HTTPS & Reverse Proxy](../https/).
  This works from anywhere, not just your home network. A LAN-only hostname can still get
  a genuine, publicly-trusted certificate via DNS-01, with no ports open to the internet.
- **`localhost` won't work** from a phone — it refers to the phone itself. Use a hostname
  or your server's LAN IP.
- Running your own CA instead? Install it on the phone — the app trusts the device's
  user-installed CA store. See [HTTPS & Reverse Proxy](../https/).
- `CORS_ORIGIN` only matters for the **web** app (see [Configuration](../configuration/)).
  Native apps send no `Origin` header and are never subject to CORS.

### If you must use plain HTTP

`http://192.168.1.10:8080` works — Android blocks unencrypted traffic by default and the
app opts back in, so a bare `docker compose` install is usable. If it fails outright,
update to the latest build.

:::caution[What plain HTTP costs you]
Nothing is encrypted. Every request carries your login token in the clear, so **anyone
else on that network can read it and stay signed in as you** until you change your password.
The app shows an amber **Not encrypted** marker while this is in effect.

Full detail and the fix: [HTTPS & Reverse Proxy](../https/). Treat plain HTTP as a
temporary state, not a setup.
:::

## iOS

Planned. Apple doesn't allow side-loading, so iOS will ship via **TestFlight** / the App Store once
the Apple Developer account is set up. Watch the repo for updates.
