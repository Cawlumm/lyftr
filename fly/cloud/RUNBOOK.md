# Lyftr Cloud: runbook

Short procedures for the one Fly machine, its volume and the R2 replica. Replace `<app>` with the app name. All `fly` commands assume `fly auth login` as an owner of the Lyftr Cloud org. Flags not confirmed against the live CLI are marked UNVERIFIED: run `--help` first.

How the pieces fit: the volume `/app/data` holds `lyftr.db` and photos. Litestream streams the database to R2 about once a second. Fly snapshots the volume daily, kept 14 days (photos live only there). On boot with no database the entrypoint restores from R2. It refuses to start empty unless `ALLOW_FRESH_DB=true`.

## Restore after the volume is lost

Phones keep new logs in their outbox meanwhile; nothing the app queued is lost.

```bash
fly volumes list --app <app>
fly machines list --app <app>
fly machine destroy <machine-id> --app <app> --force          # UNVERIFIED flags
fly volumes create lyftr_data --app <app> --region iad --size 1 --snapshot-retention 14
```

Then run the `deploy-cloud` workflow with the currently deployed tag. The new machine boots on an empty volume, restores the database from R2, and starts. Check:

```bash
fly logs --app <app>                      # look for: restored /app/data/lyftr.db from the replica
fly ssh console --app <app> -C "/app/drill.sh"
```

Exercise photos are not in R2. They come back only from a Fly volume snapshot (`fly volumes snapshots list <volume-id>`, then `fly volumes create lyftr_data --snapshot-id <id> ...`, UNVERIFIED). A volume restored from a snapshot already has a database file, so the entrypoint will not restore from R2 and that database can be up to 24 h behind. **Never boot a snapshot-restored volume against the same replica path:** it would write an older history under a path that holds a newer one. Set a new `LITESTREAM_PATH` first, as in the rollback below. Photos are low value and re-uploadable, so the default is the plain restore above.

If the boot refuses to start with "the restore from the replica failed": do not set `ALLOW_FRESH_DB`. Read the log line above it (wrong key, wrong bucket, network). Fix the secrets, redeploy, retry. Setting the flag with a broken replica starts an empty service, and the next person to register becomes admin.

## Roll back after a bad migration

Migrations only move forward. `deploy-cloud` takes a volume snapshot just before deploying and lists the newest ones (a snapshot still being written may not be listed yet; `fly volumes snapshots list <volume-id>`).

Safest path: roll forward with a fixed tag. If the data itself is damaged:

1. Create a volume from the pre-deploy snapshot (UNVERIFIED flags):

```bash
fly machine destroy <machine-id> --app <app> --force
fly volumes destroy <damaged-volume-id> --app <app> --yes      # only after you are sure
fly volumes create lyftr_data --app <app> --region iad --snapshot-id <snapshot-id> --snapshot-retention 14
```

2. Point Litestream at a fresh replica path so the post-migration history in R2 is kept but not mixed in. The snapshot's database is older than the replica, and two histories under one path must not be written:

```bash
fly secrets set LITESTREAM_PATH=lyftr-after-rollback --app <app>   # any new name; set it once, keep it
```

3. Run `deploy-cloud` with the previous good tag. Writes made between the deploy and the rollback are lost from the live database. They are still in the old replica path.

To look at the old history without touching anything, restore a point in time to a scratch file on the running machine (flags verified against the Litestream 0.5 docs; `-timestamp` lands on the nearest kept file, and snapshots are kept 7 days, see `litestream.yml`):

```bash
fly ssh console --app <app> -C "sh -c '. /app/replica-url.sh && litestream restore -config /etc/litestream.yml -timestamp 2026-01-31T09:00:00Z -o /tmp/pit.db /app/data/lyftr.db && sqlite3 /tmp/pit.db \"PRAGMA integrity_check;\"'"
```

Delete `/tmp/pit.db` afterwards. Rehearse this once before you need it (UNVERIFIED end to end). If you changed `LITESTREAM_PATH`, `replica-url.sh` picks up the new value from the environment, so run the restore with `LITESTREAM_PATH=<old>` set in front of `sh -c` so it reads the old path.

## Move region

1. Stop writes: `fly machine stop <machine-id> --app <app>`. Wait a minute so Litestream flushes, then run `fly logs` to confirm a clean stop.
2. Destroy the machine and the old volume as in "volume is lost", but create the new volume in the new region (`--region <code>`).
3. Edit `primary_region` in `fly/cloud/fly.toml`, merge, tag, run `deploy-cloud`. The new machine restores from R2.
4. Photos do not move. Accepted, as above.

If the new region is outside the US, update the privacy policy first.

## Rotate the R2 key

1. In Cloudflare create a new token for the same bucket (Object Read & Write).
2. Set both values at once (one restart):

```bash
fly secrets set --app <app> LITESTREAM_ACCESS_KEY_ID="<new id>" LITESTREAM_SECRET_ACCESS_KEY="<new secret>"
```

3. Confirm: `fly ssh console --app <app> -C "/app/drill.sh"` prints `DRILL OK`.
4. Only then revoke the old token in Cloudflare.

## Extend the volume

Volumes grow, they do not shrink. If disk fills the service stops answering; the uptime monitor tells you.

```bash
fly volumes list --app <app>
fly volumes extend <volume-id> --size 3 --app <app>     # UNVERIFIED flag name, check --help
```

## Reset a password or delete an account

These use the backend's own CLI and prompt interactively, so the session needs a terminal. There is no email at launch; this is how support works.

```bash
fly ssh console --app <app> --pty -C "/app/lyftr-api reset-password person@example.com"   # UNVERIFIED --pty
fly ssh console --app <app> --pty -C "/app/lyftr-api delete-account person@example.com"
```

`delete-account` shows what it will remove and asks you to type the address again. The address must match the stored one exactly. Paying accounts and cancelling their subscription are added with billing.

## The weekly drill is red

A red drill with a healthy service is possible while there are very few users: freshness is judged by the newest sign-in session, and nobody signing in or refreshing for 72 h reads as stalled replication. Sign in once and run it again before assuming the worst.

The drill (`/app/drill.sh`) restores the newest replica to a scratch file and checks integrity and that the newest refresh token is under 72 h old. Its failure line says which part failed.

```bash
fly ssh console --app <app> -C "/app/drill.sh"
fly logs --app <app>
fly status --app <app>
```

| Message | Likely cause and next step |
|---|---|
| restore from the replica failed | bucket, endpoint or key wrong or revoked. Check the secrets, rotate the key (above). Until it is green there is no off-site backup: only the Fly daily snapshots exist. |
| integrity_check did not print ok | the replica is damaged. Take a Fly volume snapshot now (`fly volumes snapshots create <volume-id>`), then restore a different point in time (see above) and compare. |
| newest refresh token ... is older than 72 h | replication stalled, or nobody has used the app for three days. Look for Litestream errors in `fly logs`. Restart the machine: `fly machine restart <machine-id> --app <app>`. |
| refresh_tokens is empty | a brand-new service with no logged-in user yet; sign in once, then re-run. |

A drill that is red and cannot be explained within a day is an incident: stop deploying, keep the machine up, and fix replication before anything else.

## Duplicate payment and refunds

Added with billing.
