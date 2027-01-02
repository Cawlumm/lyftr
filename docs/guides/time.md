# Time & Calendar Days

**The rule: a row records its own day. Nothing re-derives one from whoever is reading.**

An instant does not contain a day — a day is an instant *plus a place* — so every day-scoped row stores both, and travelling does not rewrite history.

- `food_logs`, `weight_logs`: `logged_at` (UTC) + `logged_on` (`YYYY-MM-DD`). The user *picks* the day.
- `food_logs` also keeps `tz_offset_minutes`, so "usually eaten at this hour" reads the clock where it was eaten.
- `workouts`: `started_at` (UTC) + `tz_offset_minutes` (offset at start). The day *follows* from where the moment happened.

**`user_settings.timezone` is not dead and is not the source of day attribution.** It answers only questions about *now*: "what is today?" for a read with no `date` param; "30 days back from your today" (`/food/history`, `/weight/stats` send no dates); and the day/offset for a write from a client too old to send one.

## Single points of truth — do not add a fifth way to get a day

- **Backend**: `backend/controllers/timezone.go` — `resolveDay` (writes), `resolveQueryDay` (reads), `daysAgoDay` (windows), `tzOffsetMinutes` (workouts). Every handler goes through one; no inline `time.Now().In(loc)` elsewhere.
- **Client**: `packages/shared/src/utils/dateUtils.ts`, one copy, imported from `@lyftr/shared`. `entryDay(e)` for diary rows, `workoutDay(w)` for workouts — never `new Date(x).getDate()` or `.toISOString().slice(0,10)` in a page. Writes go through `withLoggedOn` / `utcOffsetMinutes` in the API layer so no screen can forget the day.
- **The phone's zone while the app runs**: `apps/app/src/lib/newZone.ts`. Hermes takes the zone when it starts and another one at no moment to rely on, so nothing in the app works out local time by itself. On coming to the front the zone is compared with the one at the start; when it differs the JavaScript is loaded again, once, and the zone read then is the new start. Never during a workout or on its finish page (then right after that page is left), with a sheet open or a field in use, or with a page open that is not in `ONLY_SHOW`; then it waits for the next time the app comes to the front. It also waits until no request, session renewal or write is under way (`underWay` in shared). A new page that only shows may be added to `ONLY_SHOW`; one where something is typed may not. A browser follows the zone itself.
- **A page that stays mounted and says "today"** subscribes with `useOnNewDay` (`apps/app/src/lib/newDay.ts`): it reads again when the day became another, looked at on coming to the front and once at midnight.
- Editing a shared util is guarded by CI: the `mobile` paths filter in `ci.yml` includes `packages/shared/**`, so mobile's jest suite, the web export and the e2e gate run.

## Gotchas

- SQLite `date(started_at, ...)` returns NULL: the modernc driver writes Go's `String()` form (`2026-04-25 03:30:00 +0000 UTC`). Use `substr(x, 1, 19)` first.
- `time/tzdata` must stay imported — Alpine has no zoneinfo, so `LoadLocation` silently falls back to UTC in production only.
- Day arithmetic uses `AddDate(0, 0, n)`, never `Add(24 * time.Hour)` (DST).
