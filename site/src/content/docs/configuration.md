---
title: Configuration
description: The settings in .env, who can sign up, passwords and accounts.
---

Settings live in a `.env` file next to your `docker-compose.yml`. After a change, run
`docker compose up -d`.

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `JWT_SECRET` | *required* | Min 32-character secret for signing auth tokens. |
| `CORS_ORIGIN` | `http://localhost` | Comma-separated allow-list of client origins. Use `*` to allow any (the API is Bearer-token based, no cookies). |
| `PORT` | `80` | The port you open in the browser. |
| `LYFTR_VERSION` | `stable` | Which version runs. See [Which version you get](../backups/#which-version-you-get). |
| `BACKEND_ORIGIN` | `backend:3000` | Docker **service name**:port the frontend proxies `/api` to — not a host IP. Only change the port, to match a custom backend `PORT`. |
| `OUTER_PROXY_ADDRESSES` | unset | The web container's setting. IPs/CIDRs of your own reverse proxy in front of it, comma-separated. Its `X-Forwarded-For` then names the visitor. See [HTTPS](../https/#tell-lyftr-your-proxys-address). |
| `REGISTRATION` | `first-user` | Who may create an account: `open`, `first-user`, or `closed`. See below. |
| `INVITE_CODE` | unset | Optional. A code (at least 16 characters) people must enter to create an account. Only of use on a server you run for other people. |
| `TERMS_URL`, `PRIVACY_URL` | unset | Optional, both or neither (`http(s)` URLs). When set, sign-up asks people to agree to those pages and stores when they did. |
| `TRUSTED_PROXIES` | `172.28.0.10` (Compose); unset elsewhere | Proxy IPs/CIDRs whose `X-Forwarded-For` is believed for rate limiting. Set: exactly that list. Unset: loopback and private ranges (a startup warning in production). `none`: trust no forwarded header. See below. |
| `DEMO_MODE` | `false` | Seeds the demo account and sample data. Leave off — its password is public. |
| `OEDB_CATALOG_URLS` | GitHub Pages, then the raw catalog branch | Comma-separated copies of the open-exercise-db catalog, tried in order. Point it at a mirror to host your own; `off` imports nothing. See [Exercise Library](../exercise-library/). |

### Without Compose

If you run the backend program on its own, a few things differ. The Compose file sets these for you.

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | The port the API listens on. |
| `DB_PATH` | `./data/lyftr.db` | Where the database is. |
| `ENV` | `development` | Set `production` on a real server. It then refuses an example or empty `JWT_SECRET`. |
| `REGISTRATION` | `open` | See [below](#locking-down-registration). |
| `JWT_EXPIRY` | `3600` | Seconds until a sign-in token is renewed. The app renews it by itself. |

## Trusted proxy

Sign-in attempts are limited per address. `TRUSTED_PROXIES` says which proxy may tell Lyftr the
caller's address. Set it to the address of the proxy in front of the backend, never to the addresses
of the people using it.

The Compose file gives its own web container the fixed address `172.28.0.10` and trusts only that.
If `172.28.0.0/16` clashes with your network, change the subnet, that address and `TRUSTED_PROXIES`
in `docker-compose.yml` together. Use `none` if nothing stands in front of the backend.

A reverse proxy of your own stands one step further out, in front of the web container. Do not add it
to `TRUSTED_PROXIES`: the web container replaces `X-Forwarded-For` before the backend sees it. Name it in
[`OUTER_PROXY_ADDRESSES`](../https/#tell-lyftr-your-proxys-address) instead.

:::caution[Do not trust whole networks]
Never set `192.168.0.0/16`, `10.0.0.0/8`, `0.0.0.0/0` or `::/0`. A person inside a trusted range can
then pretend to be any address.
:::

An invalid entry stops the server from starting.

## Locking down registration

The Compose file starts with `REGISTRATION=first-user`: the first person to sign up gets the server,
and nobody else can. Once you have your account, set this in `.env` and run `docker compose up -d`:

```bash
REGISTRATION=closed
```

| Value | What it does |
|-------|--------------|
| `closed` | Nobody can sign up. Use this once you have your account. |
| `first-user` | Sign-up is open only while there is no account. The Compose default. |
| `open` | Anyone who can reach the server can sign up. |

:::caution[Why not stay on `first-user`]
`first-user` looks whether the database has any account. If your `data` folder is not where Lyftr
looks (a disk that did not mount, or Compose started from another folder), the database is new and
empty, and sign-up opens again. `closed` is in `.env`, so it holds.

While `first-user` is on and there is no account, the log says this at every start:

```
NOTICE: REGISTRATION=first-user and no accounts exist yet — registration is OPEN until
the first one is created. If this instance already had an account, its data volume is
not mounted: stop it before someone else claims it.
```

If you see it although you have signed up before, stop Lyftr and find your `data` folder.
:::

A misspelled value stops the server from starting. See `docker compose logs backend`.

## Changing your password

**Settings → Password**, in the browser and in the Android app. It asks for your current password.
You stay signed in on this device and are **signed out everywhere else**. Another device notices the
next time it reaches the server.

A password has at least 8 characters and at most 72 bytes. That is 72 plain characters; accented
letters count as two and most emoji as four.

Password managers can open the form directly: `/.well-known/change-password` leads to it. A proxy of
your own only needs to pass that path on.

## Changing your email

**Settings → Email**. It asks for your current password, and signs you out everywhere else. You sign
in with the new address from then on. Lyftr sends no mail to the old one. An address that differs only
in capital letters from another account is taken. Changing only the capitals of your own address
signs nobody out.

## If you forget your password

Lyftr sends no reset mail. Whoever runs the server sets a new password from its command line:

```bash
docker compose exec backend ./lyftr-api reset-password you@example.com
```

It asks for the new password twice and then signs that account out everywhere. Your workouts and
other data stay as they are.

To do it from a script, send the password on standard input. Read it into a variable first, so it
does not end up in your shell history:

```bash
read -rs NEWPW
docker compose exec -T backend ./lyftr-api reset-password you@example.com <<< "$NEWPW"
unset NEWPW
```

:::caution
**Do not delete the account and sign up again.** Deleting an account removes its workouts, food and
weight. With `REGISTRATION=closed` you could not sign up again either.
:::

## Deleting an account from the server

```bash
docker compose exec backend ./lyftr-api delete-account you@example.com
```

It lists what will be removed and asks you to type the address again. Anything else stops it with
nothing deleted. The address must match exactly, capitals included. If it does not, the command shows
the spellings it found.

Take a [backup](../backups/) first. If it is the only account, the command warns you: with
`first-user` the next person to sign up gets the server, and with `closed` nobody can sign in.

## The demo account

`DEMO_MODE=true` adds `demo@lyftr.local` with sample data. Its password is public, so leave it off
on a server others can reach. Turning sign-up off does not protect it.

Releases before v0.1.0-beta.10 added this account to every server, and upgrading does not remove it.
The log warns while it exists. To remove it, sign in as `demo@lyftr.local` and use **Settings →
Delete account**. If it holds your own workouts, change its password instead.

## Refreshing exercises

The server updates the exercise library by itself. See [Exercise Library](../exercise-library/).
