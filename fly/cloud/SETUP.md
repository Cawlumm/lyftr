# Lyftr Cloud: one-time setup

Run once by the founder. Nothing here is automated, and no secret goes in the repo, a chat or a PR. Day-to-day and disaster procedures are in `RUNBOOK.md`.

Region is US East (`iad`) and the backup bucket is a US location. Do not describe the service as hosted in the EU. Replace `<app>` below with your app name (it must match the `CLOUD_APP` repo variable and the `app` line in `fly/cloud/fly.toml`).

## 1. Fly organisation, app and volume

```bash
fly auth login
fly orgs create "<your org name>"          # new org, separate from the demo; add a card in the dashboard
fly apps create <app> --org <your-org-slug>
fly volumes create lyftr_data --app <app> --region iad --size 1 --snapshot-retention 14
```

`--snapshot-retention` (days, 1 to 60) is documented at https://fly.io/docs/volumes/snapshots/. Daily snapshots are the only copy of exercise photos, so 14 days matters. Check with `fly volumes list --app <app>`; there must be exactly one volume.

Then edit `fly/cloud/fly.toml`: set `app` and `CORS_ORIGIN` (your public https origin).

## 2. Cloudflare R2 bucket and key

In the Cloudflare dashboard, R2:

1. Create a bucket (for example `lyftr-cloud-db`). Location hint: a US region (Eastern North America). Do not pick the EU jurisdiction; Litestream is configured for the default endpoint.
2. Create an API token with "Object Read & Write", limited to that one bucket. Note the access key id, the secret, and the account id.
3. The endpoint is `<account-id>.r2.cloudflarestorage.com`.

## 3. Secrets on the Fly app

Generate values locally and paste them straight in. `LITESTREAM_ENDPOINT` has no `https://`.

```bash
fly secrets set --app <app> \
  JWT_SECRET="$(openssl rand -hex 32)" \
  LITESTREAM_ACCESS_KEY_ID="<r2 access key id>" \
  LITESTREAM_SECRET_ACCESS_KEY="<r2 secret>" \
  LITESTREAM_BUCKET="<bucket name>" \
  LITESTREAM_ENDPOINT="<account-id>.r2.cloudflarestorage.com" \
  INVITE_CODE="$(openssl rand -hex 12)" \
  ALLOW_FRESH_DB=true
```

`INVITE_CODE` goes in now, not later: the first account to register becomes the admin, and without the code the service would be open to anyone who finds the URL before you register. Read it back from your shell history or set a value you chose; you need it to register in step 5.

Optional: `LITESTREAM_PATH` (default `lyftr`). `TERMS_URL` and `PRIVACY_URL` are set in step 6.

`fly secrets set` before the first deploy only stages them (the app has no machine yet); that is expected.

## 4. GitHub secret and repo variables

In the repo settings:

| Kind | Name | Value |
|---|---|---|
| Secret | `FLY_CLOUD_API_TOKEN` | from `fly tokens create deploy --app <app>` (scoped to this app) |
| Variable | `CLOUD_APP` | the Fly app name |
| Variable | `CLOUD_URL` | the public origin, `https://cloud.<your-domain>` (no trailing slash) |

`deploy-cloud` stops with a clear message if any of them is empty.

## 5. First deploy and the admin account

Deploy only a tag that contains the graceful-shutdown change (#326): the 35 s kill timeout in `fly.toml` assumes the backend drains and closes its database on SIGTERM.

The domain must work before the first run, because `deploy-cloud` waits for `CLOUD_URL` to report the new version: `fly certs add cloud.<your-domain> --app <app>`, then add the DNS records it prints and wait for `fly certs check cloud.<your-domain> --app <app>` to pass. (The app has no machine before the first deploy; if `fly certs add` refuses, run the first deploy, let its last step time out, add the certificate and run it again.)

1. Tag a release whose CI run is green. Actions, "Deploy Lyftr Cloud", Run workflow, enter the tag. (The first run snapshots the volume, which is empty; that is fine.)
2. The first boot has no database and no replica, and `ALLOW_FRESH_DB=true` lets it start empty. Watch it: `fly logs --app <app>`.
3. **Register your own account immediately**, with the invite code from step 3. The first account is the admin.
4. Remove the flag, so an empty volume can never start empty again:

```bash
fly secrets unset ALLOW_FRESH_DB --app <app>
```

## 6. Add the policy links

```bash
fly secrets set --app <app> \
  TERMS_URL="https://<your-domain>/cloud/terms" \
  PRIVACY_URL="https://<your-domain>/cloud/privacy"
```

From here registration shows the consent checkbox and records when each account agreed. Share the invite code with invitees; rotate it with `fly secrets set INVITE_CODE=...`. These settings are read by the backend from the invite-and-consent change (#331); on a build without it they do nothing, and registration is open to anyone.

## 7. Monitors

- An uptime monitor on `https://cloud.<your-domain>/health`, alerting somewhere that reaches your phone.
- The weekly restore drill is `.github/workflows/cloud-restore-drill.yml`. It needs the `CLOUD_APP` variable, the `FLY_CLOUD_API_TOKEN` secret and a `CLOUD_DRILL_PING_URL` secret: the ping URL of a weekly dead-man check (for example healthchecks.io, one-day grace) that mails you when a ping is missed.

## 8. Exit gate: the R2 round trip (once, before any invitee)

This proves the real bucket, the token scope and Litestream's signal handling, which CI cannot.

```bash
# 1. Prove replication is running and the drill passes on the live machine.
fly ssh console --app <app> -C "/app/drill.sh"
```

Expect `DRILL OK`. Then destroy the database on purpose and let the entrypoint restore it:

```bash
# 2. Stop the machine, then wipe the volume's database by replacing the volume.
fly machines list --app <app>
fly machine destroy <machine-id> --app <app> --force
fly volumes list --app <app>
fly volumes destroy <volume-id> --app <app> --yes
fly volumes create lyftr_data --app <app> --region iad --size 1 --snapshot-retention 14
```

Run `deploy-cloud` again with the same tag. The boot log must say `restored /app/data/lyftr.db from the replica`, and you must be able to log in with the account from step 5. If the boot refuses to start instead, that is the safety working; read the message and `RUNBOOK.md`.

Last, run the "Cloud restore drill" workflow once by hand (Actions, Run workflow). It must be green and the dead-man check must show the ping: that proves the deploy token may run `fly ssh` and that the drill sees the bucket settings from there. Then break it on purpose once (a wrong `LITESTREAM_SECRET_ACCESS_KEY`, one restart): the run must be red with no ping. Put the right key back.

Commands in this file were written from the Fly docs and not run. Anything that errors on a flag name: run `fly <command> --help`.
