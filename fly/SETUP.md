# Fly.io Demo Instance — Setup Guide

One-time setup for the public demo at `demo.lyftr.app` (or your chosen subdomain).

## Prerequisites

```bash
# Install flyctl
curl -L https://fly.io/install.sh | sh

# Log in
fly auth login
```

## 1. Create the app and volume

```bash
# From the project root
fly apps create lyftr-demo            # or your preferred name
fly volumes create lyftr_data --app lyftr-demo --region fra --size 1
```

## 2. Set secrets

```bash
fly secrets set JWT_SECRET=$(openssl rand -hex 32) --app lyftr-demo
```

## 3. Update fly.toml

Edit `fly.toml` — set `app`, `CORS_ORIGIN` and `[env].CORS_ORIGIN` to your final URL
(e.g. `https://lyftr-demo.fly.dev` or `https://demo.lyftr.app`).

## 4. Deploy

```bash
fly deploy --app lyftr-demo
```

The first deploy will:
- Start the Go backend
- Seed the demo user (`demo@lyftr.local` / `password123`) — this happens because
  `fly.toml` sets `DEMO_MODE = "true"`. It is off by default everywhere else, and
  without it the demo deploys with no account to log into
- Begin importing the whole exercise catalog (800+ exercises, English and Spanish) from open-exercise-db in the background (under a minute)
- Once the catalog is in, seeds the sample data: a four-day program, 10 weeks of workouts,
  90 days of weigh-ins and four weeks of food

## 5. The reset

Nothing to set up. At every start, and at the top of every hour, `fly/reset.sh` runs
`lyftr-api demo-reset --delete-every-account`: it deletes **every account** and everything in
it, then writes the demo account again with sample data built from `backend/seed`, its dates
counted from that moment. So the demo never ages, and a deploy is all it takes to change what
it shows.

- It keeps the exercise catalog, exercise ids and the last catalog sync.
- It is one transaction, so the server keeps running and a failed reset changes nothing.
- The command refuses to run unless `DEMO_MODE` is on. Never put it on a real instance.
- A `lyftr.seed.db` left on the volume by an earlier build is not read. Delete it if you like.

## 6. Custom domain (optional)

```bash
fly certs add demo.lyftr.app --app lyftr-demo
```

Then add a CNAME `demo.lyftr.app → lyftr-demo.fly.dev` in your DNS.
Update `CORS_ORIGIN` in `fly.toml` and redeploy.

## Ongoing operations

```bash
# Check logs
fly logs --app lyftr-demo

# Check the reset job's own log (persists across restarts/redeploys)
fly ssh console --app lyftr-demo -C "cat /app/data/reset.log"

# Manual reset
fly ssh console --app lyftr-demo -C "/app/reset.sh"

# A restart resets too
fly apps restart lyftr-demo

# Redeploy after code changes
fly deploy --app lyftr-demo
```

## Architecture

Single Fly machine running:
- **nginx** (port 80) — serves React SPA, proxies `/api/` → localhost:3000
- **Go backend** (port 3000) — in a restart loop
- **a shell loop** — runs `reset.sh` at the top of every hour

SQLite DB lives on a persistent Fly volume at `/app/data/lyftr.db`.
