---
title: Backups & Updates
description: Back up your Lyftr data (a single SQLite file) and update to the latest version safely.
---

All of your Lyftr data — workouts, programs, weight, nutrition — lives in **one SQLite file**.
Backing up is copying that file. Updating is pulling the latest image. Your data survives both.

## Where your data lives

The database is stored on a Docker volume and mounted at `./data/lyftr.db` next to your
`docker-compose.yml`. That single file *is* your instance.

## Back up

Copy the database file. For a personal instance with little write traffic, a live copy is fine:

```bash
cp ./data/lyftr.db ./data/lyftr.db.backup
```

For a guaranteed-consistent copy (e.g. right before an update), stop the stack first, then copy:

```bash
docker compose down
cp ./data/lyftr.db ./data/lyftr.db.backup
docker compose up -d
```

### Automate it (cron)

A nightly backup keeping the last 7 days:

```bash
0 3 * * * cp /path/to/lyftr/data/lyftr.db /path/to/backups/lyftr-$(date +\%F).db && \
  find /path/to/backups -name 'lyftr-*.db' -mtime +7 -delete
```

## Export your data

A backup is the whole database, for restoring it. An export is your data in a form you can read
anywhere: open **Settings → Take everything out** in the app and choose

- **Export everything (JSON)**: workouts, programs, custom exercises, weight, food and settings.
  Weights are in pounds whatever unit you use, and the file says so.
- **Export workouts (CSV)**: one row per set, with the weight in your unit
  (named in the column header). Dates are the local time of each workout, and durations read like
  `1h 5m`.

Exercise photos are not included; they stay in the `data` folder with the database.

**Settings → Bring workouts in** can **import** workout history from a CSV with one row per set, including Lyftr's own
CSV export. It brings in workouts only.

A server also reads a whole account back from the JSON export (`POST /api/v1/restore`, the file as the
body, up to 20 MB); there is no button for it yet. It adds what the account does not hold, overwrites
nothing and carries no photos, so to restore a whole instance, use a backup of the database.

From the server's shell, the same files without signing in:

```bash
docker compose exec backend ./lyftr-api export --email you@example.com --format json > lyftr.json
docker compose exec backend ./lyftr-api export --email you@example.com --format csv > workouts.csv
```

## Restore

Stop the stack, drop the backup in place, start again:

```bash
docker compose down
cp ./data/lyftr.db.backup ./data/lyftr.db
docker compose up -d
```

If you turned on `PHONE_SYNC`, run this once before anybody uses the app again. It makes every phone
send what it holds, so that nothing saved after the backup stays on one phone only:

```bash
docker compose exec backend ./lyftr-api sync-restored
```

## Update to the latest version

```bash
docker compose pull
docker compose up -d
```

Your data volume is preserved across updates.

:::tip[Pin a stable version]
`latest` is built from `main`: the newest features, and the newest rough edges. For a stable
target, pin both images to the same released tag in your compose file — `cwlumm/lyftr-backend:<tag>`
and `cwlumm/lyftr-frontend:<tag>`, with `<tag>` taken from the
[Releases](https://github.com/Cawlumm/lyftr/releases) page (they look like `vX.Y.Z`).
:::

:::note
Back up **before** every update. It's one file — you have no excuse.
:::
