---
title: Troubleshooting
description: Fixes for common Lyftr problems with starting, signing in, ports and the exercise library.
---

The common issues, and how to fix them. Not listed here? Open an issue on
[GitHub](https://github.com/Cawlumm/lyftr/issues) or ask in [Discord](https://discord.gg/hfFWsrebQA).

## The container does not start

Read the log. The server says which setting is wrong:

```bash
docker compose logs backend
```

The usual causes are an empty or example `JWT_SECRET`, or a misspelled value in `.env`.

If Docker says the pool **overlaps with other one on this address space**, another network already
uses `172.28.0.0/16`. See [Trusted proxy](../configuration/#trusted-proxy).

## `502 Bad Gateway` after loading the page

Usually `BACKEND_ORIGIN` points at the wrong place. The web container reaches the API over Docker's
own network, so it needs the **service name** (`backend`), not your server's name or address. The log
shows:

```
connect() failed (111: Connection refused)
```

Leave it at `backend:3000`. If you changed the backend's port in `docker-compose.yml`, change only
the number.

## Sign-in problems

- **Too many requests. Wait a moment and try again.** Sign-in is limited to 10 tries at once, then 10
  a minute, per address.
- **Registration is closed on this server.** That is [`REGISTRATION`](../configuration/#locking-down-registration)
  at work. With the Compose default only the first account can be made.
- **Forgot the password?** [Set a new one from the server](../configuration/#if-you-forget-your-password).
- **Signed out on every device** after you changed `JWT_SECRET`: that is expected. Sign in again.

## Port already in use

If host port 80 is taken (another web server, or a reverse proxy), move Lyftr to a free port with
`PORT=8080` in `.env`, then restart. If you're running a reverse proxy, see
[HTTPS & Reverse Proxy](../https/).

## The phone or another device cannot connect

- Use an address the phone can reach: your server's name or network address, not `localhost`.
- If the address works in the phone's browser but not in the app, it is usually the certificate. With
  your own CA, install it on the phone. See [HTTPS and reverse proxy](../https/#private-ca--self-signed-certificates).
- The Android app's error message names the cause. If it does not, update the app.

## A large import fails behind your own proxy

An error 413 or 504 while importing a CSV comes from the proxy. See the two nginx lines under
[nginx + Certbot](../https/#nginx--certbot).

## The screen turns off during a workout in the browser

Over plain HTTP the workout screen shows **The screen may turn off during your workout. Open Lyftr
over HTTPS to keep it awake.** Use [HTTPS](../https/), or the Android app.

## No barcode scanner in the browser

The scan button only appears on an `https://` page (or on `localhost` on the server itself). Use
[HTTPS](../https/), or the Android app. Your own private CA is enough.

## No exercises show up

The server fills the exercise library from its own list in the first seconds after it starts. While
it has none, the picker says **The exercise library is still loading**. If that stays, check that
`OEDB_CATALOG_URLS` is not set to `off` or to an address your server cannot reach. The log says what
went wrong:

```bash
docker compose logs backend | grep -i exercises
```

In the web app, the admin can also press **Refresh cached** under **Exercise library** in
**Settings** to try now. See [Exercise Library](../exercise-library/).
