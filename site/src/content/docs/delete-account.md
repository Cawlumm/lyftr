---
title: Delete your account
description: How to delete your Lyftr account and everything in it, in the app, on the web, or from the server.
---

**App:** Lyftr · **Developer:** Carter Lumm

Deleting an account removes the account and everything attached to it: workouts, programs,
food and weight logs, notes, saved foods and any pictures you uploaded. It cannot be undone.

:::caution[A subscription goes on]
Deleting your account does not cancel Lyftr Pro. Apple goes on charging until you cancel: open
**Settings** in Lyftr and tap **Manage subscription**, or on your iPhone open Settings, your name,
Subscriptions. Do this first. While the app uses your own server, only the way through the iPhone's
Settings is there.
:::

You may want a copy before you start: see [Get your data](../help/#get-your-data).

## An account on our server

1. Open **Settings**, then **Account**.
2. Tap **Delete account**.
3. Confirm with your password. If you sign in with Apple or Google, you confirm with them.

This also deletes what you logged from that phone. Another phone you signed in on can still hold a copy.

Your account leaves our database straight away and our backups after 14 days. The
[privacy policy](../privacy/#accounts-on-our-server) says what stays longer, and why.

If you cannot sign in, set a new password first: tap **Forgot password?** where you sign in. If that does
not work, [write to us](../help/#write-to-us).

## An account on your own server

1. Open **Settings**, in the app or the web app.
2. Tap **Delete account** at the bottom of the page.
3. Enter your password and confirm.

If you cannot sign in, or you run the server, delete the account from the command line:

```bash
docker compose exec backend ./lyftr-api delete-account you@example.com
```

The command shows what will be removed and asks you to type the address again before it deletes
anything. The address must match the stored one exactly, letter case included.

If somebody else runs the server, ask them. They hold your data and can delete it with the command above.

## The public demo

The demo at `lyftr-demo.fly.dev` resets to sample data every hour, so anything you add is gone
by itself. Its shared demo account cannot be deleted. To try deleting an account, create a new
one with **Create account** first.

More on what Lyftr does with data is in the [privacy policy](../privacy/#delete-your-account-and-data).
