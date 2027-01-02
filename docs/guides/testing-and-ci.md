# Test Requirements

**CI is the e2e gate. Local runs are the fast checks CI does not cover.**

`ci.yml` triggers on `push: branches: ['**']`, so every push runs Playwright. Running it locally too buys minutes of earlier warning at real cost on a small machine: a Chromium fleet plus Metro can exhaust RAM, and the resulting `worker process exited unexpectedly` reads exactly like a broken test. If your machine has room, run it; a failure there is not automatically a failure in the code.

Before a commit or push:

```bash
cd backend && go test ./... -timeout 180s   # ./... — see the gap below
cd backend && go vet ./...                  # CI does not run this
# formatting: use the normalised loop below, NOT bare `gofmt -l .`
npm run lint -w @lyftr/mobile
npm run shared:test && npm run type-check -w @lyftr/mobile
npm run test -w @lyftr/mobile -- --ci --maxWorkers=4
```

Then push and **watch the run** (`gh pr checks <n>` or a Monitor). Pushing is not finishing.

Four small scripts for around a push:

- `scripts/run-check.sh NAME CMD...` runs a test command in UTC, as CI does, keeps the whole log and exits with the command's own code. Never `| tail` a test run: the pipe exits 0 when tests fail. The app's tests take the machine's time zone, so a fault that shows only in UTC passes here and fails on CI.
- `scripts/bundle-check.sh` is CI's bundle budget: run it after a change to the app's code or dependencies.
- `scripts/known-red.sh BRANCH` says whether a branch is red and where. Ask it about the parent before pushing a stacked branch; fix the fault there and merge it down.
- `scripts/flaky.sh` lists the e2e tests that passed only on their retry, which a green run hides.

## Where CI's coverage stops — do not over-trust it

- **Go: all packages** (`go test ./...`). Keep new packages inside `./...` rather than a hand-maintained list — `utils/validation.go`, which owns every API error sentence, was once invisible to CI.
- **No `gofmt`, no `go vet`, no `govulncheck`** — formatting is yours to verify. Not with bare `gofmt -l .` on a Windows checkout: git hands you CRLF, gofmt emits LF, so it reports every file. Normalise first (local-only dodge; on Linux/LF plain `gofmt -l` is correct):

  ```bash
  for f in $(git ls-files '*.go'); do
    diff -q <(tr -d '\r' < "$f") <(tr -d '\r' < "$f" | gofmt) >/dev/null || echo "$f"
  done
  ```

- **Firestore:** the `firestore` job runs the contract tests of `accounts` and `phonesync` against SQLite and Google's emulator (a container, pinned by digest), only when that side, its interfaces or `go.mod` changed. The emulator checks neither indexes nor time-to-live rules.
- **App jobs:** Playwright runs against the compose stack (nginx + Expo web export + backend) as four `e2e-shard` jobs (`--shard=N/4`) in the official `mcr.microsoft.com/playwright` image tagged to the lockfile's `@playwright/test`; `e2e-app` only aggregates them and carries the required check name. Never put `playwright install-deps` back — apt against the runner's mirror trickled at ~80 KB/s and timed the job out. `perf.spec.ts` holds LCP/CLS tripwires; `polish.spec.ts` walks every route at four widths in both themes. `web-export` builds the export and enforces the bundle budget in `apps/app/perf-budget.json`.
- **The e2e stack runs on the built-in exercise list**, as a new server does (an empty `OEDB_CATALOG_URLS`), and a CI step fails the shard if the backend did not say so. The list lies in two places because each Docker build sees only its own folder: `apps/app/assets/exercises.json` is the source, `backend/oedb/exercises.json` the copy `apps/app/scripts/build-exercises.mjs` writes, and `TestBuiltIn_IsTheAppsList` fails when they differ.
- **e2e is path-filtered** to `backend/**` or `apps/app/**` (and `packages/shared/**` via the mobile filter). A native-only change still runs it; jest and type-check stand behind native code.
- **Markdown-only *pushes* run nothing** (`paths-ignore`), but pull requests always run, deliberately: `main` requires these checks, and a workflow skipped at the trigger leaves them Pending forever, so a docs-only PR could never merge. The per-job `changes` filter keeps that run near-free.

**Rules:**
- Never push a change you have seen fail. Red CI is fixed forward, never abandoned.
- Fix the root cause; never skip or comment out a failing test.
- Run e2e locally when you want the signal first or are reproducing red CI — free the RAM first (`dev-doctor.ps1`, close Metro/Expo).
