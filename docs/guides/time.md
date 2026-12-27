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
- Editing a shared util is guarded by CI: the `mobile` paths filter in `ci.yml` includes `packages/shared/**`, so mobile's jest suite, the web export and the e2e gate run.

## Gotchas

- SQLite `date(started_at, ...)` returns NULL: the modernc driver writes Go's `String()` form (`2026-04-25 03:30:00 +0000 UTC`). Use `substr(x, 1, 19)` first.
- `time/tzdata` must stay imported — Alpine has no zoneinfo, so `LoadLocation` silently falls back to UTC in production only.
- Day arithmetic uses `AddDate(0, 0, n)`, never `Add(24 * time.Hour)` (DST).
