# Failing Requests

**The rule: every request settles, and only the server may end a session.**

A promise that never settles is a dead app: anything gated on it (`saving`, `isLoading`, a disabled button) stays that way until the process is killed (#145 — a token refresh on bare `axios`, which has `timeout: 0`).

| the failure | what we do |
|---|---|
| timeout, dropped connection, 5xx, proxy 502/504 (no answer) | keep the session, surface the error, let them retry |
| refresh answers 400/401/403 (server revoked it) | clear the tokens, `onAuthFailure` |

Silence is not a verdict: signing out on it ends a live workout whenever someone passes a dead spot in gym wifi, and a self-hosted backend restart answering 502 must not evict anyone.

## Single points of truth

- **`packages/shared/src/client.ts`** — one axios instance, `REQUEST_TIMEOUT` on every call *including the refresh*, `sessionWasRevoked` for the table above, `refreshOnce` so a burst of 401s shares one round-trip instead of racing to rotate the same token. Native and web share it.
- **`apiErrorMessage(err, fallback)`** — the only way to turn an error into words. Never read `err.response.data.error` at a call site: the failures that matter most have no response. It routes those to `networkFailureMessage`, which names cleartext blocks, bad certificates and timeouts from the native detail RN hides on the XHR.
- **`packages/shared/src/stores/workoutOutbox.ts`** (`workoutOutbox`) and **`apps/app/src/lib/finishWorkout.ts`** — a finished workout is written to the outbox before any request leaves, then the server gets `FINISH_WAIT_MS` (4 s) to answer; no answer means it stays on the phone as a "Not uploaded" row in the Workouts list and uploads itself, once, under its `client_id`. Both layouts finish through `finishWorkout` (`finishWorkout.guard.test.ts` holds it); nothing else calls `workoutAPI.create` for a session. The outbox never signs anyone out and sends through the client only; `outboxVerdict` (beside `sessionWasRevoked`) decides retry, auth or rejected (a coded 402, the plan ended, is `lapsed`: kept pending, the pass stops). `flushOutbox` in `lyftr.ts` is the one way to ask it to try, `useOutboxTriggers` decides when.
- **`packages/shared/src/stores/logOutbox.ts`** (`createLogOutbox`, key `lyftr_log_outbox`) and **`apps/app/src/lib/saveLog.ts`** — a weigh-in or food log goes the same way as a workout: written to the outbox, then `runQueuedSave` (`lib/queuedSave.ts`, the wait `finishWorkout` also uses) gives the server `SAVE_WAIT_MS` (4 s); no answer means a "Not uploaded" row in the Diary or Weight list and one upload under its `client_id`. It is a queue of its own, not the workout one: a bundle that only knows `workout.create` drops every other kind it reads. The entry freezes the day the person picked (`logged_on` + `logged_at`, never rebuilt at upload), and `entry.client_id` must equal `payload.client_id`. Only the binding in `lyftr.ts` calls `weightAPI.log` / `foodAPI.log` (`logSave.guard.test.ts`); `flushOutbox` flushes both queues. Pending food counts in the diary day's totals, nothing else (charts, history, Home stay the server's).
- **`syncOwner`** (`packages/shared/src/stores/workoutSession.ts`, driven by `lyftr.ts`) — the one place that decides whose workout in progress is in the slot. A session records its `owner` (user + server, the pair the outboxes key on); sign-out never discards it, and another account signing in gets it parked in `lyftr_parked_sessions` until its owner returns. `runFinish` refuses a session that is not the signed-in account's.
- **Say it where the tap was.** `ConfirmSheet` takes an `error` and stays open, so a failed confirm shows why with the retry under the same finger; a banner at the top of a scrolled list is saying nothing.

## Gotchas

- **A bare `axios.*` call is not the client:** it skips the timeout, auth header and interceptor. `client.ts` has exactly two on purpose — the `/info` probe (8s, fails fast) and the refresh (cannot use `api` without recursing into its own interceptor). Both pass an explicit `timeout`; a third without one re-opens #145.
- **RN does not report timeouts like the web:** no `ECONNABORTED`, no `request._timedOut` — just the literal string `timeout` on the XHR's `_response`. `classifyNetworkError` matches it.
- **Reproduce network failure with a black hole, not a stopped server.** A stopped server gives an instant ECONNREFUSED and hides every bug of this class; a proxy that accepts and never replies is the faithful model.
- **Deleting a workout remembers its `client_id`** (`deleted_workout_client_ids`, written in `WorkoutStore.Delete`'s transaction): a phone that lost the first answer and retries after the delete gets `410 WORKOUT_DELETED`, which `outboxVerdict` calls `gone` and the outbox drops, so the delete sticks. A replay still ignores a changed body by design: never reuse a `client_id` after editing the workout (Open to fix restores a rejected entry, which the server never stored).
