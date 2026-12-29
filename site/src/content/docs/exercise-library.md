---
title: Exercise Library
description: Lyftr keeps its own copy of the exercise catalog and refreshes it daily. No API key, no setup.
---

Lyftr comes with an **800+ exercise library** in English and Spanish. There is no API key and
nothing to import. Your server keeps its own copy and keeps it up to date.

## How it stays up to date

- The server downloads the library from open-exercise-db when it starts and every 24 hours after. It
  is a set of plain files, about 2 MB per language.
- If a download fails, it tries again after 1 minute, then 5, then every 30.
- Search and browsing use your server's own copy, so logging a workout never waits for the internet.
- Your server makes the small list pictures once and keeps them next to the database. Full pictures
  load straight from open-exercise-db.

## Your own copy of the library

The server needs outbound HTTPS to `cawlumm.github.io`, with `raw.githubusercontent.com` as a
fallback. To use your own copy instead, serve open-exercise-db's `catalog` branch from any web server
and set `OEDB_CATALOG_URLS` in `.env`. `off` downloads nothing.

## The library in Settings

In the web app, the admin (the first account) has an **Exercise library** section in **Settings**. It
shows how many exercises your server has, when it last updated, and whether that failed. **Refresh
cached** updates now.

If the list is empty on a new server, see [No exercises show up](../troubleshooting/#no-exercises-show-up).

## When an exercise is removed

If the library drops an exercise, it leaves the picker. Your workouts and programs keep it as you
logged it. Nothing you logged is deleted.

If a download lists less than half of what your server has, Lyftr takes it to be broken and hides
nothing. If the removal is real, press **Refresh cached** and confirm with **Sync and hide**.

## Your own exercises

You can add exercises of your own, with a picture and steps. They sit beside the library ones, and
their pictures are stored in your `data` folder.
