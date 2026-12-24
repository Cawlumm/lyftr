---
title: HTTPS & Reverse Proxy
description: Put Lyftr behind Caddy or nginx with automatic HTTPS (Let's Encrypt) for a public, secure instance.
---

Lyftr's container serves plain HTTP on a host port. Put it behind a reverse proxy that terminates
HTTPS — **this is the recommended setup for every install, not just public ones.** Your login token
travels on every request, and on plain HTTP anyone else on the network can read it.

If Lyftr never leaves your LAN you can still have a genuine, publicly-trusted certificate with no
ports open to the internet — see [LAN-only](#lan-only-get-a-real-certificate-anyway-recommended) below.

:::caution[Port conflict]
By default the compose file publishes Lyftr on host port **80** (`PORT=80`). A reverse proxy also
wants 80/443, so first move Lyftr to a different host port — set `PORT=8080` in your `.env` — and
point the proxy at `localhost:8080`.
:::

## Caddy (easiest — automatic HTTPS)

[Caddy](https://caddyserver.com) fetches and renews Let's Encrypt certificates for you. A one-line
`Caddyfile`:

```caddyfile
lyftr.example.com {
    reverse_proxy localhost:8080
}
```

Then reload Caddy. That's it — HTTPS is live and auto-renewing.

## nginx + Certbot

```nginx
server {
    server_name lyftr.example.com;

    location / {
        proxy_pass http://localhost:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Lyftr's own nginx overwrites `X-Forwarded-For` with the connecting address, and so should yours
(`$remote_addr`, as above) so a client cannot choose its own address. If your proxy does not run on
the same host or Docker network as Lyftr, set `TRUSTED_PROXIES` to its address (see
[Configuration](../configuration/)).

Importing a workout history or restoring an account from its export sends a file of up to 20 MB and
can run for a couple of minutes, so a proxy
of your own in front of Lyftr needs `client_max_body_size 21m;` and `proxy_read_timeout 180s;` (Caddy
needs no change). Without them a large import or restore fails with the proxy's own 413 or 504.

Then issue a certificate with [Certbot](https://certbot.eff.org):

```bash
sudo certbot --nginx -d lyftr.example.com
```

## LAN-only? Get a real certificate anyway (recommended)

If Lyftr never leaves your network, you can still have a genuine, publicly-trusted
certificate — no ports open to the internet. Use a domain you own, point a record at a
private address, and let Caddy prove ownership over DNS instead of HTTP:

```caddyfile
lyftr.home.example.com {
    tls {
        dns cloudflare {env.CF_API_TOKEN}
    }
    reverse_proxy localhost:8080
}
```

This is the best option by a distance: every device trusts it out of the box, nothing is
exposed, and renewal is automatic. It needs a domain you control and a DNS provider with an
API — [Caddy's DNS provider modules](https://github.com/caddy-dns) cover most of them.

## Private CA / self-signed certificates

If you have no domain and must use your own CA, the mobile app can work with it, but there
are rules that trip people up:

- **Install the CA on the device**, not just the server. On Android: *Settings → Security →
  Encryption & credentials → Install a certificate → CA certificate*. On iOS: install the
  profile, then enable it under *Settings → General → About → Certificate Trust Settings*.
- **The certificate must carry a Subject Alternative Name.** A Common Name alone has not
  been accepted for years. If you connect by IP, the IP must be in the SAN as an
  `IP Address` entry — a `DNS` entry will not match.
- Use RSA ≥ 2048 or EC ≥ 256, SHA-256 or better, and TLS 1.2+.
- **Use a current Android build.** The app trusts the device's user-installed CA store;
  older builds ignored it entirely and reported that they couldn't reach the server even
  though the server was fine. If a private CA isn't working, update the app first.

Your own CA is enough for the web app's barcode scanner too — browsers grant camera access
based on the page being `https://`, not on who issued the certificate. You don't need a
publicly-trusted certificate for that, though you do need the CA installed so the browser
stops warning.

:::caution[Plain HTTP is an escape hatch, not a setup]
Android blocks unencrypted HTTP by default. The Lyftr Android app opts back in, so
`http://<lan-ip>:8080` works for a standard `docker compose` install — otherwise the
documented quick-start would be unusable on a phone. But understand what you're accepting:

Nothing is encrypted. Every request carries your login token in the clear, so **anyone else
on that network can read it and stay signed in as you** — on a home LAN that includes guests
and any compromised device. A captured token stays valid until you change your password or
email (which signs out every other device, see [Configuration](../configuration/#changing-your-password)),
or until `JWT_SECRET` changes, which signs out every user on the instance.

**Barcode scanning stops working in the web app.** Browsers only allow camera access on a
secure page, so on plain HTTP there is no scan button. This is a browser rule, not a Lyftr
setting — no configuration turns it back on. The Android app is unaffected: it uses the
phone's camera directly.

**The screen can sleep mid-workout in the web app.** Keeping the screen on during a session
uses the browser's [Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API),
which, like the camera, is only offered to a secure page. Over plain HTTP the workout screen
says so and carries on. The Android app keeps the screen on either way.

Use it to get running, then move to HTTPS. If you own a domain, the DNS-01 route above gets
you a real certificate on a LAN-only hostname with no ports open — that is the fix, not a
workaround. **Settings** says **not encrypted** beside your server while plain HTTP is in effect.
:::

## Point Lyftr at your public origin

After the proxy is up, set `CORS_ORIGIN` to your HTTPS URL so browser and mobile clients are
allowed, and restart:

```bash
# in .env
CORS_ORIGIN=https://lyftr.example.com
```

```bash
docker compose up -d
```

See [Configuration](../configuration/) for the full list of variables, and the
[Mobile App](../mobile/) page for pointing the phone app at your new HTTPS server.
