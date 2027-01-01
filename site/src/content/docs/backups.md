---
title: Backups & Updates
description: Back up your Lyftr data (one folder) and update to the latest version safely.
---

All of your Lyftr data (workouts, programs, weight, food, exercise photos) lives in **one folder**.
To back up, stop the server for a moment and copy that folder. To update, pull the new images. Your
data survives both.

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

**Put an export back**, on the same page as the export, reads a whole account back from the JSON export,
up to 20 MB (or send the file as the body of `POST /api/v1/restore`). It adds what the account does not
hold, overwrites nothing and carries no photos, so to restore a whole instance, use a backup of the
database.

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

## Update

[Back up](#back-up) first. The database is upgraded when the new version starts and only moves
forward: to go back to an older version you need that copy.

```bash
docker compose pull
docker compose up -d
```

Your data stays.

### Which version you get

A new install runs the newest release. To choose another version, set `LYFTR_VERSION` in `.env`:

| `LYFTR_VERSION` | What you get |
|-----|--------------|
| `stable` (or not set) | The newest release. |
| A version, such as `v1.0.0` | That release, until you change it. |
| `latest` | The newest code, ahead of any release. |

Release notes are on the [Releases](https://github.com/Cawlumm/lyftr/releases) page.

:::caution[Installed before December 28, 2026?]
Your `docker-compose.yml` says `:latest`, so you run the newest code. To follow releases instead,
wait until a release comes out that is newer than your last update. Then change `:latest` to
`:stable` in both `image:` lines and update. Do not do it before: your database may already be newer
than the release.
:::

## With Portainer

The [Portainer stack](../self-hosting/#portainer) keeps its data in a Docker volume, not in a `data`
folder. To back it up, stop the stack in Portainer and run this on the server:

```bash
docker volume ls    # find the name that ends in lyftr-data
docker run --rm -v <that name>:/data -v "$PWD":/backup alpine tar -czf /backup/lyftr-data.tar.gz -C /data .
```

Then start the stack again. To update, redeploy the stack and pull the images again.
