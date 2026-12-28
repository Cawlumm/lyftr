---
title: Delete your account
description: How to delete your Lyftr account and everything in it, in the app, on the web, or from the server.
---

**App:** Lyftr (`local.lyftr.app`) · **Developer:** cwlumm, publisher of the open-source
[Lyftr project](https://github.com/Cawlumm/lyftr)

Deleting an account removes the account and everything attached to it: workouts, programs,
food and weight logs, notes, saved foods and any pictures you uploaded. It cannot be undone.

## In the app or the web app

1. Open **Settings**.
2. Tap **Delete account** at the bottom of the page.
3. Enter your password and confirm.

The web app works the same way, in a browser. You do not need to reinstall anything.

## On a server you run

If you cannot sign in, or you run the server, delete the account from the command line:

```bash
docker compose exec backend ./lyftr-api delete-account you@example.com
```

The command shows what will be removed and asks you to type the address again before it deletes
anything. The address must match the stored one exactly, letter case included.

## Someone else's server

Ask whoever runs it. They hold your data and can delete it with the command above.

## The public demo

The demo at `lyftr-demo.fly.dev` resets to sample data every hour, so anything you add is gone
by itself. Its shared demo account cannot be deleted. To try deleting an account, create a new
one with **Create account** first.

More on what Lyftr does with data is in the [privacy policy](../privacy/#delete-your-account-and-data).
