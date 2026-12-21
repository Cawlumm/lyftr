# Tracking types

**The rule: the exercise says what to ask for; the set says what it is.** Inputs come from the exercise's resolved tracking type (`weight_reps`, `reps`, `time`, `distance_time`, `time_weight`). How a logged set reads, and whether it counts in a stat, comes from the fields the set holds, never from the type. A type can change (override, import, merge) and old sets must still read correctly; nothing rewrites logged sets when a type changes. Distance is stored in **meters**, duration in seconds; the display unit follows the weight unit (kg → km, lb → mi).

## Single points of truth

- **Go** `backend/stores/tracking_type.go`: `TrackingTypes`, `ValidTrackingType`, `DefaultTrackingType` (catalog rows get theirs from the sync, every sync), `ResolvedTrackingTypeSQL` (the per-user override join, in one place). A test holds the Go list to `trackingTypes.json`.
- **`packages/shared/src/utils/trackingType.ts`** (list in `trackingTypes.json`): `trackingTypeOf(exercise)` is the only reader of `exercise.tracking_type` (missing or unknown is `weight_reps`); `setInputs(type)` says which inputs to render; `countsForWeightStats(set)` is `!is_warmup && reps >= 1` (SQL twin `s.is_warmup = 0 AND s.reps >= 1`, no join on type); `isSetLogged(set, type)`; `formatSet(set, { unit, t })` and `paceLabel`. No screen branches on the type string or writes its own set label.
- **`utils/distance.ts`**: `metersToDisplay` / `displayToMeters` / `distanceUnitLabel`. **`utils/duration.ts`**: the digit mask (`sanitizeDurationInput`, `durationDigitsToSeconds`, `secondsToDurationDigits`) — digits fill from the right as `h mm ss`, because Android `decimal-pad` has no colon. Both fold digits through `number.ts`.
- The catalog default is a pure function of what the snapshot provides, so a sync cannot lose it; a user's choice for a catalog exercise lives in `exercise_tracking_overrides`, never on the shared row. **The server never zeroes fields a type "should not" have.**
