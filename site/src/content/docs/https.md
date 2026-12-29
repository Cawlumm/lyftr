---
title: HTTPS & Reverse Proxy
description: Put Lyftr behind Caddy or nginx with automatic HTTPS (Let's Encrypt) for a public, secure instance.
---

Lyftr's container serves plain HTTP on a host port. Put it behind a reverse proxy that terminates
HTTPS. **Do this for every install, not only public ones.** Your sign-in token goes with every
request, and on plain HTTP anyone else on the network can read it.

If Lyftr stays on your home network you can still get a real certificate with no open ports. See
[LAN-only](#lan-only-get-a-real-certificate-anyway-recommended) below.

:::caution[Port conflict]
By default the compose file publishes Lyftr on host port **80** (`PORT=80`). A reverse proxy also
wants 80/443, so first move Lyftr to a different host port — set `PORT=8080` in your `.env` — and
point the proxy at `localhost:8080`.
:::

## Caddy (easiest — automatic HTTPS)

[Caddy](https://caddyserver.com) gets and renews the certificate for you. This is the whole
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

Write `X-Forwarded-For` as above (`$remote_addr`), so a visitor cannot choose their own address,
and [tell Lyftr your proxy's address](#tell-lyftr-your-proxys-address).

Importing a workout history or restoring an account from its export sends a file of up to 20 MB and
can run for a couple of minutes, so a proxy
of your own in front of Lyftr needs `client_max_body_size 21m;` and `proxy_read_timeout 180s;` (Caddy
needs no change). Without them a large import or restore fails with the proxy's own 413 or 504.

Then issue a certificate with [Certbot](https://certbot.eff.org):

```bash
sudo certbot --nginx -d lyftr.example.com
```

## Tell Lyftr your proxy's address

This needs a Lyftr version newer than 1.0.0. Version 1.0.0 ignores the setting.

Do this with every proxy. Lyftr limits sign-in attempts per address. Behind a proxy, every request
comes from the proxy, so all your users share one address and one limit: a few wrong passwords by
anyone can lock everyone out for a while.

`OUTER_PROXY_ADDRESSES` in `.env` names your proxy. Lyftr's web container then takes the visitor's
address from the `X-Forwarded-For` header your proxy sends, and only on requests from that address.
`TRUSTED_PROXIES` is a different setting and stays as it is.

### Find the address

The address to name is the one Lyftr's web container sees, which is often not the proxy's address on
your network. So read it from the log. Before you set anything, open Lyftr through your proxy, then:

```bash
docker compose logs --tail 20 frontend
```

The first field of a request line is the address. Ignore the `127.0.0.1` lines, which are the
container checking itself. Set it and restart:

```bash
OUTER_PROXY_ADDRESSES=172.28.0.1
```

```bash
docker compose up -d
```

Open Lyftr from your phone on mobile data. The log line must now show the phone's public address.
If the value cannot be used, the web container does not start, and
`docker compose logs frontend` says which entry is wrong.

:::caution[Check that visitors differ before you name anything]
Some Docker setups hide every address: rootless Docker, Docker Desktop (Windows and macOS), and IPv6
visitors to a Docker network without IPv6. There, every visitor shows as the Docker gateway (such as
`172.28.0.1`), with or without your proxy. Naming the gateway then lets **any visitor who reaches the
port** choose their own address and get around the sign-in limit.

So name the gateway only if nothing but your proxy can reach the port (see below). Otherwise open
Lyftr directly, without the proxy, from two devices: if the log shows the same address for both,
Docker is hiding them.
:::

### Proxy on the same host (Caddy or nginx installed on the server)

Publish Lyftr on the loopback address, so that only programs on this server can reach it:

```bash
PORT=127.0.0.1:8080
OUTER_PROXY_ADDRESSES=172.28.0.1
```

`172.28.0.1` is the gateway of the Compose network, which is how the web container usually sees a
program on the host. Use the address from your log if it differs. Keep the proxy pointed at
`localhost:8080`. (The Portainer stack calls the first setting `HTTP_PORT`.)

### Proxy on another machine

Name that machine's address as the log shows it, for example:

```bash
OUTER_PROXY_ADDRESSES=192.168.1.20
```

If you can, let only that machine reach the Lyftr port in your firewall. Other visitors cannot set
their address either way.

### Proxy in a container (Traefik, Caddy)

Put the proxy on Lyftr's network with a fixed address, and name that address. With Caddy in a
`docker-compose.override.yml` beside Lyftr's file:

```yaml
services:
  caddy:
    image: caddy
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile
      - caddy-data:/data
    networks:
      lyftr:
        ipv4_address: 172.28.0.20

volumes:
  caddy-data:
```

```caddyfile
lyftr.example.com {
    reverse_proxy frontend:80
}
```

```bash
OUTER_PROXY_ADDRESSES=172.28.0.20
PORT=127.0.0.1:8080
```

A Traefik that runs from a file of its own joins the network the same way. The network is named after
Lyftr's folder, usually `lyftr_lyftr` (`docker network ls`). Set the same two lines in Lyftr's `.env`;
`PORT` moves Lyftr off port 80, which Traefik needs:

```bash
OUTER_PROXY_ADDRESSES=172.28.0.20
PORT=127.0.0.1:8080
```

```yaml
# Traefik's compose file
services:
  traefik:
    networks:
      lyftr_lyftr:
        ipv4_address: 172.28.0.20

networks:
  lyftr_lyftr:
    external: true
```

```yaml
# docker-compose.override.yml beside Lyftr's file
services:
  frontend:
    labels:
      - traefik.enable=true
      - traefik.docker.network=lyftr_lyftr
      - traefik.http.routers.lyftr.rule=Host(`lyftr.example.com`)
      - traefik.http.routers.lyftr.tls.certresolver=letsencrypt
      - traefik.http.services.lyftr.loadbalancer.server.port=80
```

`letsencrypt` is the name of the certificate resolver in your Traefik setup.

### More than one proxy

With something in front of your proxy too, such as a CDN or a tunnel, name every one of them,
comma-separated. Each must add to the header rather than replace it: in nginx,
`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` on the inner one. Caddy and Traefik
replace the header from senders they do not know, so list the outer service in their trusted proxy
setting.

For a CDN, name every address range it publishes, not only the address in your log: requests arrive
from all of them. A tunnel client running beside Lyftr (such as `cloudflared`) is different. It is what
the web container sees, with a local address: the Docker gateway, or its own container's address. Name
that one.

Name proxies only, never a range that your users are in. Lyftr refuses IPv4 ranges wider than `/12`,
and IPv6 ranges wider than `/7`.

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
API, and a Caddy build that includes your provider's
[DNS module](https://github.com/caddy-dns).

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

:::caution[Plain HTTP is a last resort]
The Android app accepts `http://` addresses, so a fresh install works before you have a certificate.
But nothing is encrypted: **anyone on that network can read your sign-in token and stay signed in as
you** until you change your password or email, or change `JWT_SECRET`.

In the browser you also lose two things, because browsers only allow them on `https://` pages:

- **Barcode scanning.** There is no scan button.
- **Keeping the screen on** during a workout.

The Android app shows **not encrypted** beside your server in **Settings**.
:::

## If another site calls your API

The web app and the Android app need no extra setting behind a proxy. Set `CORS_ORIGIN` only if a web
page on a different address calls your server, then run `docker compose up -d`:

```bash
CORS_ORIGIN=https://other.example.com
```

Next: [point the phone app at your address](../mobile/).
