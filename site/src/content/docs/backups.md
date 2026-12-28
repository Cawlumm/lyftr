---
title: Backups & Updates
description: Back up your Lyftr data (one folder) and update to the latest version safely.
---

All of your Lyftr data — workouts, programs, weight, nutrition, exercise photos — lives in **one folder**.
Backing up is stopping the server for a moment and copying that folder. Updating is pulling the latest
image. Your data survives both.

## Where your data lives

In the `data` folder next to your `docker-compose.yml`. The database in it is `lyftr.db`. While Lyftr runs,
the newest entries can still be in a second file beside it, `lyftr.db-wal`, before they move into the
first.

## Back up

Run these next to your `docker-compose.yml`. Lyftr is away for a few seconds:

```bash
mkdir -p backups
docker compose stop backend
sudo tar -czf "backups/lyftr-$(date +%F-%H%M).tar.gz" data
docker compose start backend
```

:::caution[Do not copy only `lyftr.db` while Lyftr runs]
This page used to say that was fine. It is not: the copy can miss your newest entries, because they are
still in `lyftr.db-wal`. If you have a script that does it, replace it with the one below, and make a
fresh backup today.
:::

### Automate it (cron)

Save this as `backup.sh` next to your `docker-compose.yml`. It keeps the last 7 days:

```bash
#!/bin/sh
cd "$(dirname "$0")" || exit 1
mkdir -p backups
docker compose stop backend
tar -czf "backups/lyftr-$(date +%F-%H%M).tar.gz" data && saved=yes
docker compose start backend
# Old ones go only when a new one was made.
[ "$saved" = yes ] && find backups -name 'lyftr-*.tar.gz' -mtime +7 -delete
```

Then run it every night at 3, from root's list (`sudo crontab -e`):

```bash
0 3 * * * sh /path/to/lyftr/backup.sh
```

Keep a copy on another machine too. A backup on the same disk is lost with the disk.

## Export your data

A backup is everything, for restoring it. An export is your data in a form you can read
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

Stop the stack, put the present folder aside, unpack the backup in its place, start again:

```bash
docker compose down
sudo mv data "data-before-restore-$(date +%F-%H%M)"
sudo tar -xzf backups/lyftr-2026-01-31-0300.tar.gz
docker compose up -d
```

Delete the folder you put aside once everything looks right.

If your backup is a single `lyftr.db` file, do the same, but instead of unpacking make a new `data` folder
with only that file in it, named `lyftr.db`. Never put it beside an old `lyftr.db-wal`: the entries in
there would come back over it. Exercise photos are in `data-before-restore-…`, so copy the other folders in it
over too.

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
Back up **before** every update. It takes a few seconds.
:::
