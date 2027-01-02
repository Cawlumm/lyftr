---
title: Exercise Library
description: Lyftr brings its own list of 800+ exercises. No download, no API key, no setup.
---

Lyftr comes with an **800+ exercise library** in English and Spanish. It is part of the server, so
there is nothing to download, no API key and nothing to import. It works without internet.

## What is in it

- Every exercise has its name, muscles and equipment.
- Many have a moving figure and short how-to lines. The others show which muscles they train.
- There are no photos and no long written steps.

A new version of Lyftr brings the newer list. Updating the server is all you do.

## If your server is older than this

Versions up to 1.1 downloaded the library, with photos and long written steps. After an update:

- Everything your server already has stays: the exercises, the written steps, and the small
  pictures it made.
- Four exercises have a new name: Rope Waves, Sled Sprint, Stair Climber and Half-Ball Cable Crunch
  With Side Bends. Your workouts stay with them.
- The full photos were never on your server. The browser still asks for one where there is no figure
  to show. If it is gone, you see the equipment instead.

## A catalog of your own

To use another catalog, serve it as plain files from any web server and set `OEDB_CATALOG_URLS` in
`.env`. The server reads it when it starts and every 24 hours after. If a download fails, it tries
again after 1 minute, then 5, then every 30. `off` adds nothing and leaves what you have.

The two addresses older examples named (`cawlumm.github.io` and `raw.githubusercontent.com`) are
retired. A server still set to them uses the built-in list.

## The library in Settings

In the web app, the admin (the first account) has an **Exercise library** section in **Settings**. It
shows how many exercises your server has, when it last read the list, and whether that failed.
**Refresh cached** reads it again.

If the list is empty on a new server, see [No exercises show up](../troubleshooting/#no-exercises-show-up).

## When an exercise is removed

If the library drops an exercise, it leaves the picker. Your workouts and programs keep it as you
logged it. Nothing you logged is deleted.

If a catalog of your own lists less than half of what your server has, Lyftr takes it to be broken
and hides nothing. If the removal is real, press **Refresh cached** and confirm with **Sync and hide**.

## Your own exercises

You can add exercises of your own, with a picture and steps. They sit beside the library ones, and
their pictures are stored in your `data` folder.
