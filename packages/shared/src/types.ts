// Domain types — the single definition for web and mobile. These mirror the Go structs
// in backend/models/models.go; when an API response shape changes, change it here.
export interface User {
  id: number
  email: string
  // Absent from a user persisted before the field existed; read it as "not an admin".
  is_admin?: boolean
  created_at: string
  updated_at?: string
}

// A bar and the plate sizes owned, as stamped on them in that unit (never converted).
export interface PlateSet {
  bar: number
  sizes: number[]
}

export interface UserSettings {
  user_id: number
  weight_unit: 'lbs' | 'kg'
  calorie_target: number
  protein_target: number
  carb_target: number
  fat_target: number
  /** Whether a person saved a target. False: the numbers were handed out and are not shown. Set by the
   *  server, never sent; absent from a server older than it, which shows them. */
  targets_chosen?: boolean
  workout_layout?: 'list' | 'gym'
  // Client-only (device storage, not persisted server-side):
  rest_enabled?: boolean        // master rest-timer on/off
  rest_seconds_default?: number // default rest seconds, seeds new exercises
  // The four below follow the account. Absent from servers older than they are.
  plates_lbs?: PlateSet
  plates_kg?: PlateSet
  food_hidden?: boolean
  weight_hidden?: boolean
  less_motion?: boolean
  /** IANA zone the server buckets this user's day-scoped data in. */
  timezone: string
  /**
   * What the person wants to be called (#170). Empty means they never set one and
   * the screens fall back to their email — see `displayName`. Optional because a
   * settings payload from an instance older than this field simply omits it.
   */
  display_name?: string
  /**
   * When onboarding finished, or null while it is pending. Optional AND nullable on
   * purpose: an instance older than onboarding omits the key, which means "done", while
   * an explicit null means "this account has not onboarded". See `needsOnboarding`.
   */
  onboarded_at?: string | null
  goal?: '' | 'build_muscle' | 'get_stronger' | 'lose_weight' | 'stay_consistent'
  /** 0 = unset, otherwise 1..7. */
  days_per_week?: number
  experience?: '' | 'new' | 'some' | 'experienced'
  equipment?: string[]
}

/** The write body of PUT /settings: any settings field, plus the write-only completion flag. */
export type UserSettingsPatch = Partial<UserSettings> & { onboarding_done?: boolean }

export interface Exercise {
  id: number
  /** The same everywhere: the catalogue's id, or a custom exercise's own. Absent on a row the catalogue no longer knows. */
  uid?: string
  name: string
  // The English name, sent where `name` is a translation of it (absent from older servers).
  catalog_name?: string
  muscle_group: string
  secondary_muscles: string[]
  category: string
  equipment: string
  description: string
  // The steps, one per entry. Absent from a server older than the list: see exerciseSteps.
  instructions?: string[]
  image_url?: string
  // The catalog's picture of the movement's end; image_url is its start. Absent for custom
  // exercises, from lists that show thumbnails only, and from older servers.
  image_url_end?: string
  video_url?: string
  // Created by the signed-in user and visible to them alone. Absent from servers older
  // than custom exercises, which is the same as false.
  is_custom?: boolean
  // Hidden from search; history that references it still reads.
  archived?: boolean
  // Set when the exercise was merged: its history now lives under this id.
  merged_into_id?: number
  // Random id of the user's own picture; changes on replace, so it doubles as the cache key.
  // Absent when there is none (and on servers older than custom-exercise photos).
  photo_id?: string
  // What a set of this exercise asks for, after the signed-in user's override. Read it with
  // trackingTypeOf: servers older than tracking types omit it, which means weight_reps.
  tracking_type?: string
  // True when the user's own choice replaces the catalog default (catalog exercises only).
  tracking_type_overridden?: boolean
}

// The body of POST /exercises and PUT /exercises/:id. muscle_group is required; the
// server fills equipment (body-only) and category (strength) when they are omitted.
export interface CustomExerciseInput {
  name: string
  muscle_group: string
  equipment?: string
  category?: string
  // Omitted on create: the server picks the category's default. Omitted on update: it keeps the stored one.
  tracking_type?: string
  secondary_muscles?: string[]
  description?: string
  instructions?: string[]
  // Create only: one per form, so a retried POST returns the row it already made.
  client_id?: string
}

// How many of the signed-in user's rows reference an exercise, so a merge can say what moves.
export interface ExerciseUsage {
  workouts: number
  program_days: number
  /** Asked with a merge target: program days that list both (a merge combines them). Absent
   *  from a server older than that. */
  shared_program_days?: number
}

export interface ExerciseMergeResult {
  moved_workouts: number
  moved_program_days: number
  into: Exercise
}

export interface Set {
  id?: number
  set_number: number
  reps: number
  weight: number
  duration?: number
  distance?: number
  rpe?: number
  is_warmup?: boolean
  // The id the app sent when it added this set to a finished workout.
  client_id?: string
}

export interface WorkoutExercise {
  id?: number
  workout_id?: number
  exercise_id: number
  order_index?: number
  notes?: string
  exercise: Exercise
  rest_seconds?: number
  /** Run label; rows sharing it and adjacent form a superset. null/absent = none. */
  superset_group?: number | null
  sets: Set[]
}

export interface Workout {
  id: number
  user_id?: number
  name: string
  notes?: string
  duration: number
  started_at: string
  /** UTC offset in minutes when the workout started, e.g. -240. Absent on pre-migration rows. */
  tz_offset_minutes?: number
  created_at: string
  exercises: WorkoutExercise[]
  // Present on the create response when finishing auto-progressed routine targets (#40).
  progression?: ProgressionResult
}

/** What GET /workouts?short=N answers; the client puts it back together as workouts. */
export interface ShortWorkouts {
  workouts: (Pick<Workout, 'id' | 'name' | 'started_at' | 'tz_offset_minutes'> & {
    exercises?: { exercise_id: number; sets?: Partial<Pick<Set, 'reps' | 'weight' | 'is_warmup'>>[] }[]
  })[]
  exercises: Pick<Exercise, 'id' | 'name' | 'catalog_name' | 'muscle_group' | 'equipment' | 'is_custom' | 'tracking_type'>[]
}

// Summary of staged routine suggestions, used for the finish toast (#40).
export interface ProgressionResult {
  program_id: number
  program_name: string
  count: number
  is_pr?: boolean
}

export interface WeightLog {
  id: number
  user_id?: number
  weight: number
  notes?: string
  logged_at: string
  /** Calendar day the entry is filed under, YYYY-MM-DD. Stored server-side, never re-derived. */
  logged_on: string
  /** Echoed when the entry was saved under one; absent on older servers and rows. */
  client_id?: string
  created_at?: string
}

export interface FoodLog {
  id: number
  user_id?: number
  name: string
  /** The product this entry was, so Recent can be matched against Favorites. '' when unbranded. */
  brand?: string
  meal: 'breakfast' | 'lunch' | 'dinner' | 'snacks'
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
  servings: number
  serving_size?: string
  /** The serving as a number, in {@link serving_unit}. 0 when unknown — see FoodSearchResult. */
  serving_quantity?: number
  serving_unit?: 'g' | 'ml' | ''
  barcode?: string
  image_url?: string
  logged_at: string
  /** Calendar day the entry is filed under, YYYY-MM-DD. Stored server-side, never re-derived. */
  logged_on: string
  client_id?: string
  created_at?: string
}

export interface DailyStats {
  date: string
  total_calories: number
  total_protein: number
  total_carbs: number
  total_fat: number
  total_fiber: number
  workout_count: number
}

export interface FoodSearchResult {
  /** Nobody entered any figure: its zeros mean nothing. */
  no_numbers?: boolean
  name: string
  brand?: string
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber: number
  serving_size: string
  /**
   * The serving as a number the UI can do arithmetic with, so a food can be logged as
   * "15 ml" rather than "0.15 servings". `serving_size` stays the label people read
   * ("1 Tbsp (15 ml)"); it is OpenFoodFacts free text and is not parseable.
   *
   * 0 or absent means no quantity is known — OpenFoodFacts often has a serving but not
   * its size — and the screens then stay on servings rather than invent a weight.
   */
  serving_quantity?: number
  serving_unit?: 'g' | 'ml' | ''
  /** Set on OpenFoodFacts rows; search hits carry it so selecting one can re-read the product. */
  barcode?: string
  image_url?: string
  source: 'off' | 'saved' | 'manual'
}

export interface SavedFood {
  id: number
  name: string
  brand?: string
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber: number
  serving_size: string
  /** See FoodSearchResult — kept so logging a favourite can still offer weight. */
  serving_quantity?: number
  serving_unit?: 'g' | 'ml' | ''
  barcode?: string
}

export interface FoodHistoryPoint {
  /** Absent on an older server. */
  fiber?: number
  date: string
  calories: number
  protein: number
  carbs: number
  fat: number
}

export interface WeightStats {
  latest: number
  starting: number
  min: number
  max: number
  avg: number
  total_entries: number
  change_7d: number
  change_30d: number
}

export interface ProgramSet {
  id?: number
  /** The lasting id a server gives, for what is kept beside the program (pro/weekDoc.ts). */
  uid?: string
  set_number: number
  target_reps: number
  target_weight: number
  // Seconds and meters; 0 = no target. Absent from servers older than tracking types.
  target_duration?: number
  target_distance?: number
  // The weight was taken away by hand, so no workout fills it in again. Phone only: a server keeps
  // this to itself.
  weight_cleared?: boolean
  // Pending auto-progression suggestion (#40) — present when the last workout beat
  // this set's target. The user approves it on the routine (copies into target_*).
  suggested_reps?: number
  suggested_weight?: number
  suggested_is_pr?: boolean
}

export interface ProgramExercise {
  id?: number
  /** See ProgramSet. */
  uid?: string
  program_day_id?: number
  exercise_id: number
  order_index?: number
  notes?: string
  exercise: Exercise
  rest_seconds?: number
  superset_group?: number | null
  sets: ProgramSet[]
  // The id the app sent when it added this exercise on its own.
  client_id?: string
}

// One slot in a program's repeating cycle: a workout day (its own ordered
// exercises/sets) or a rest day (exercises always empty). Days repeat in
// order_index order once the sequence is exhausted — NOT locked to a calendar week
// (a 6-day cycle repeats every 6 days regardless of which weekday it lands on).
export interface ProgramDay {
  id?: number
  /** See ProgramSet. */
  uid?: string
  program_id?: number
  order_index: number
  is_rest_day: boolean
  name?: string
  exercises: ProgramExercise[]
  client_id?: string
}

export interface Program {
  id: number
  /** See ProgramSet. */
  uid?: string
  name: string
  notes?: string
  created_at: string
  days: ProgramDay[]
  // Which entry of `days` is due today — computed server-side from WHICH day the
  // most recent program workout was logged against: the next workout day after it
  // in cycle order (rest days are never due; wraps to the first workout day).
  current_day_index: number
  // The days already trained in the current round. Absent from older servers.
  done_day_ids?: number[]
  // A starter plan, which the routine limit does not count. Absent from older servers.
  starter?: boolean
}

// What every one-part program request answers: the round as it stands and only the changed days.
export interface ProgramChange {
  program_id: number
  name: string
  notes: string
  current_day_index: number
  done_day_ids: number[]
  // Every day in order; one that is missing was removed.
  day_ids: number[]
  days: ProgramDay[]
}

export interface PlannedSet {
  // A set the exercise already has; leave out for a new one. With it, a target left out stays as
  // it is; a new set's left out is 0.
  id?: number
  target_reps?: number
  target_weight?: number
  target_duration?: number
  target_distance?: number
}

export interface AddProgramDayRequest {
  client_id?: string
  name?: string
  is_rest_day?: boolean
  position?: number
  // Any of the user's days, to copy.
  copy_of?: number
}

export interface AddProgramExercisesRequest {
  position?: number
  exercises: {
    client_id?: string
    exercise_id: number
    notes?: string
    rest_seconds?: number
    sets?: PlannedSet[]
  }[]
}

// Only what is sent changes. `sets` is the exercise's whole list.
// A swap to an exercise with another tracking type must send `sets` (REQUIRED otherwise).
// Undo of a removed day or exercise is restoreDay / restoreExercise.
export interface UpdateProgramExerciseRequest {
  exercise_id?: number
  notes?: string
  rest_seconds?: number
  sets?: PlannedSet[]
}

// What POST /programs/starter takes: the onboarding answers plus a client_id that makes a retry
// return the program the first call built.
export interface StarterPlanRequest {
  client_id: string
  goal: 'build_muscle' | 'get_stronger' | 'lose_weight' | 'stay_consistent'
  days_per_week: number
  experience: 'new' | 'some' | 'experienced'
  equipment: string[]
}

// An exercise's "last time": the working sets of the newest workout that has one (GET
// /exercises/last-sets). Weight in lbs, seconds, meters.
export interface LastSet {
  reps: number
  weight: number
  duration: number
  distance: number
}

export interface LastTime {
  exercise_id: number
  /** Absent for a workout this phone sent or still has to send. */
  workout_id?: number
  started_at: string
  tz_offset_minutes?: number
  sets: LastSet[]
}

// GET /exercises/last-sets. It says whose it is (see lastSets.ts).
export interface LastSetsAnswer {
  user_id: number
  exercises: LastTime[]
}

export interface ActiveSessionSet {
  /** A lasting id, given when the set joins a running workout and kept wherever the set moves: what a button outside the app names the set by. Never sent to the server. A session saved by an older build gets them when read back. */
  uid?: string
  set_number: number
  target_reps: number
  target_weight: number
  // Seconds and meters, from the plan; absent or 0 is no target.
  target_duration?: number
  target_distance?: number
  // Set when the time or distance above is last time's, not the plan's (fillFromLast).
  target_from_last?: boolean
  actual_reps: number
  actual_weight: number
  completed: boolean
  // Edited from the set options menu; absent rpe is unset, never 0.
  is_warmup?: boolean
  rpe?: number
  // Carried so a set keeps them into the saved workout.
  duration?: number
  distance?: number
  // Gym-mode stopwatch: epoch ms it started. Elapsed is derived from it; never sent to the server.
  timer_started_at?: number
  // Links back to the routine's ProgramSet so finishing can auto-progress that
  // target (issue #40). Absent for freestyle sessions and ad-hoc added sets.
  program_set_id?: number
  /** Given when the set is ticked, so undo finds it after sets or exercises move. Never sent to the server. */
  log_id?: string
  /** When the set was ticked (epoch ms). Never sent to the server. */
  done_at?: number
}

export interface ActiveSessionExercise {
  exercise_id: number
  exercise: Exercise
  notes: string
  rest_seconds?: number
  superset_group?: number | null
  sets: ActiveSessionSet[]
  /** A changed day's exercise: its numbers are its own, and last time's are never laid over them. */
  own_numbers?: boolean
}

// What the plan says about a session, copied when it starts so the workout and its finish screen
// need no request.
export interface SessionPlan {
  /** The day being trained, as the plan names it. */
  day_name: string
  /** The workout day after it; null when the plan has no other. */
  next_day_name: string | null
  /** That day's place among the plan's workout days, from 1. */
  next_day_number?: number
}

export interface ActiveSession {
  /** `log_id`s of the ticked sets, oldest first; absent in a session saved before undo existed. */
  logged?: string[]
  /** Done sets taken out, for Undo to put back; `id` stands in `logged` at the moment of removal. */
  removed?: { id: string; exercise_id: number; exIdx: number; setIdx: number; set: ActiveSessionSet }[]
  program_id?: number
  plan?: SessionPlan
  /** Workouts this account had finished when this one started; absent when that was not known. */
  finished_before?: number
  /** The experience answered at onboarding, as it stood when this one started ('' when never asked); absent when settings had not been read. */
  experience?: string
  // WHICH day of the program's cycle this session was started under — persisted on
  // the created workout so the server's due-day tracker follows what was actually
  // logged (not a blind count). Absent for freestyle sessions.
  program_day_id?: number
  /** Every day this workout stands for when it was made of several, its own the last. */
  covered_day_ids?: number[]
  name: string
  started_at: string
  /** UTC offset in minutes when the workout started, e.g. -240. Absent on pre-migration rows. */
  tz_offset_minutes?: number
  exercises: ActiveSessionExercise[]
  device_id?: string
  /** Lower-case v4 uuid made at start: the server files the finished workout under it, so a retry is the same request. Sessions saved by an older build get one when read back. */
  client_id?: string
  /** Who started it: the same pair the outboxes key on. Absent on sessions saved by an older build; the first signed-in account claims those. */
  owner?: SessionOwner
  /** Exercises a new lifter was shown before their first set, by id: the clock starts with the first. */
  looked?: number[]
  /** When the person last said to go on with a workout left open (epoch ms); never sent. */
  resumed_at?: number
  /** Ids of the actions from outside the app (the lock screen's buttons) this session has taken in, so one that is delivered again counts once; never sent. */
  applied_actions?: string[]
  /** The highest `seq` among them: what native is told it may forget, with every snapshot. */
  remote_seq?: number
  /** The set a press outside the app put back in front (an undo), so the app's picture and the lock screen's agree; gone with the next tick. Never sent. */
  front_uid?: string
}

export interface SessionOwner {
  user_id: number
  server_url: string
}

// A finished workout waiting on the phone until the server has it. `payload` is the frozen
// request body (duration and offset included), `session` the snapshot "Open to fix" restores.
export interface OutboxEntryBase {
  kind: string
  client_id: string
  user_id: number
  server_url: string
  payload: Record<string, any>
  queued_at: string
  attempts: number
  state: 'pending' | 'rejected'
  last_error?: string
}

export interface WorkoutOutboxEntry extends OutboxEntryBase {
  kind: 'workout.create'
  session: ActiveSession
}

// A weigh-in waiting on the phone. The payload is frozen at save: `logged_at`, `logged_on`
// and `client_id` are what the server gets, wherever the phone is when it uploads.
export interface WeightOutboxEntry extends OutboxEntryBase {
  kind: 'weight.log'
  payload: { weight: number; notes?: string; logged_at: string; logged_on: string; client_id: string } & Record<string, any>
}

export interface FoodOutboxEntry extends OutboxEntryBase {
  kind: 'food.log'
  payload: { name: string; meal: string; logged_at: string; logged_on: string; client_id: string } & Record<string, any>
}

export type LogOutboxEntry = WeightOutboxEntry | FoodOutboxEntry

// A finished workout waiting on the phone until the server has it. `payload` is the frozen
// request body (duration and offset included), `session` the snapshot "Open to fix" restores.
// Kept as the workout entry so existing workout code is unchanged; see AnyOutboxEntry.
export type OutboxEntry = WorkoutOutboxEntry

export type AnyOutboxEntry = WorkoutOutboxEntry | WeightOutboxEntry | FoodOutboxEntry

/** How long a stretch the muscle map shows, the shortest first. */
export const MAP_SPANS = ['week', 'month', 'year', 'all'] as const
export type MapSpan = typeof MAP_SPANS[number]

/** The limits without Pro, as the hosted service sends them. An absent one is no limit. */
export interface FreeLimits {
  /** Of their own; only for accounts made from the launch date on. */
  programs?: number
  exercises?: number
  /** Packets found by their barcode, in the person's own day. */
  scans_a_day?: number
  /** How far back the charts of a lift and of body weight go. */
  chart_months?: number
  /** Suggested weights taken, one an exercise, in all. */
  suggestions?: number
  /** Changed weeks, in all. */
  changed_weeks?: number
  /** The longest stretch of the muscle map. */
  muscle_map?: MapSpan
}

/** What the hosted service says about an account with each session. A server of one's own says
 *  nothing, and nothing means no limit. */
export interface Grant {
  /** What is free without Pro. */
  free_limits?: FreeLimits
  /** The account's name at the payment company. */
  shop_id?: string
}

export interface AuthResponse extends Grant {
  token: string
  refresh_token: string
  user: User
}

export interface PersonalRecord {
  weight: number
  reps: number
  estimated_1rm: number
  date: string
  workout_id: number
  // Absent from servers older than tracking types. Seconds, meters, and seconds per km.
  tracking_type?: string
  longest_duration?: number | null
  farthest_distance?: number | null
  best_pace?: number | null
}

export interface ExerciseHistoryPoint {
  date: string
  max_weight: number
  total_volume: number
  sets_count: number
}

export interface HistorySet { weight: number; reps: number }

export interface ExerciseWorkoutEntry {
  workout_id: number
  name: string
  started_at: string
  tz_offset_minutes?: number
  sets: HistorySet[]
  is_record: boolean
}

export interface ExerciseRecord {
  reps: number
  weight: number | null
  workout_id: number | null
  started_at: string | null
  tz_offset_minutes?: number
  is_new: boolean
}

// value is lbs, or reps for the bodyweight bests.
export interface ExerciseBest {
  value: number
  workout_id: number
  started_at: string
  tz_offset_minutes?: number
  is_new: boolean
}

export interface ExerciseSummary {
  workouts: number
  bodyweight: boolean
  last: ExerciseWorkoutEntry | null
  best_set: {
    weight: number
    reps: number
    workout_id: number
    started_at: string
    tz_offset_minutes?: number
  } | null
  est_1rm: number | null
  records: ExerciseRecord[]
  bodyweight_records: {
    best_reps: ExerciseBest | null
    best_total_reps: ExerciseBest | null
    max_added: ExerciseBest | null
  } | null
  recent: ExerciseWorkoutEntry[]
  record_workout_ids: number[]
  range_counts: { '30': number; '90': number; '365': number; all: number }
}

export interface ExerciseProgressPoint {
  workout_id: number
  name: string
  started_at: string
  tz_offset_minutes?: number
  sets: HistorySet[]
  est_1rm: number | null
  max_weight: number
  volume: number
  best_reps: number
  total_reps: number
  max_added: number
  is_record: boolean
  count: number
  /** Local Monday (week) or 1st of the month (month) of a bucketed point. */
  bucket_day?: string
}

export interface ExerciseProgress {
  bucket: 'workout' | 'week' | 'month'
  points: ExerciseProgressPoint[]
  last_started_at: string | null
  last_tz_offset_minutes?: number
}

export interface LoginRequest {
  email: string
  password: string
}

export interface RegisterRequest {
  email: string
  password: string
  invite_code?: string
  consent?: boolean
}

export type SocialProvider = 'apple' | 'google'

/** A sign-in with a provider as the phone got it. The provider was given the SHA-256 of `nonce` in small
 *  hex, so the token alone is of no use to whoever finds it. */
export interface SocialProof {
  provider: SocialProvider
  id_token: string
  nonce: string
  /** Apple's, for telling Apple when the account is deleted. */
  authorization_code?: string
}

/** The same proof may be sent again, with what the server asked for, until it has worked once. */
export interface SocialSignInRequest extends SocialProof {
  consent?: boolean
  invite_code?: string
  /** Joins the sign-in to the account that has the address already. */
  password?: string
}

export interface SignInMethods {
  password: boolean
  social: { provider: SocialProvider; email: string; added_at: string }[]
}

/** Who asks for a change of the account: its password, or a fresh sign-in with a provider it has. */
export type AccountProof = { current_password: string } | { social: SocialProof }

/** What /auth/refresh and /me/password return: credentials without a user body. */
export interface TokenPair extends Grant {
  token: string
  refresh_token: string
}

export interface ChangeEmailRequest {
  email: string
  current_password: string
}

export type ChangePasswordRequest = AccountProof & { new_password: string }

// The sync fields are absent from servers older than the one that added them.
export interface ExerciseCacheStatus {
  count: number
  syncing?: boolean
  last_synced_at?: string | null
  last_attempt_at?: string | null
  next_attempt_at?: string | null
  last_failed?: boolean
  last_failure?: 'unreachable' | 'other' | null
}

export interface YearReviewMonth {
  workouts: number
  volume_lbs: number
}

export interface YearReviewExercise {
  exercise_id: number
  name: string
  workouts: number
  sets: number
}

export interface YearReviewMuscle {
  muscle: string
  sets: number
}

export interface YearReviewRecord {
  exercise_id: number
  name: string
  before_lbs: number
  best_lbs: number
  gain_lbs: number
  // Absent from a server older than these.
  equipment?: string
  catalog_name?: string
  is_custom?: boolean
  before_reps?: number
  best_reps?: number
  best_day?: string
}

export interface YearReview {
  year: number
  min_workouts: number
  eligible: boolean
  workouts: number
  duration_seconds: number
  volume_lbs: number
  sets: number
  reps: number
  best_week_streak: number
  active_weeks: number
  weeks: number[]
  months: YearReviewMonth[]
  weekdays: number[]
  hours: number[]
  top_exercises: YearReviewExercise[]
  muscles: YearReviewMuscle[]
  records: { count: number; top: YearReviewRecord[] }
}

// Workout CSV import. The server answers a preview for the file as parsed, then an import for
// the same file with the person's choices.
export interface ImportNewExercise {
  muscle_group: string
  category: string
  equipment: string
}

/** What to do with one exercise name in the file: an existing exercise's id, or create one. */
export type ImportMappingChoice = number | { new: ImportNewExercise }

export interface ImportOptions {
  unit?: 'kg' | 'lb'
  date_order?: 'dmy' | 'mdy'
  /** Keyed by the exercise name as written in the file (`source_name`). */
  mapping?: Record<string, ImportMappingChoice>
}

export interface ImportWarning {
  /** Stable code; the wording lives in the catalog (see `warningLine`). */
  code: string
  count: number
  /**
   * The first occurrence, by code: set_type_flattened is dropset, failure or other; unreadable_value
   * is "<field>: line N" or "duration: <text>"; row_skipped is "line N"; workout_unreadable_date is
   * the file's date text; workout_too_large is "<title> YYYY-MM-DD". See `warningDetail`.
   */
  detail?: string
}

export interface ImportPreviewExercise {
  source_name: string
  /** Sets of this exercise in the file. */
  count: number
  /** Workouts that contain it. */
  workouts: number
  /** Set when Lyftr resolved the name itself (how: custom, alias, exact or normalised). */
  match: { id: number; name: string; how: string } | null
  suggestions: { id: number; name: string }[]
  /** Set only when there is no match. muscle_group is empty when nothing in the name says. */
  new_guess: ImportNewExercise | null
}

export interface ImportMonth {
  /** YYYY-MM. */
  month: string
  workouts: number
}

export interface ImportPreview {
  format: string
  /** The unit the server will use: the file's own, the one sent, or '' when still needed. */
  unit: 'kg' | 'lb' | ''
  needs_unit: boolean
  needs_date_order: boolean
  workouts: number
  sets: number
  /** YYYY-MM-DD, the file's own wall-clock days. */
  first_date: string
  last_date: string
  already_imported: number
  /** Workouts per month, first to last month of the file, gaps as 0. Absent from an older server. */
  months?: ImportMonth[]
  exercises: ImportPreviewExercise[]
  warnings: ImportWarning[]
}

export interface ImportResult {
  imported: number
  skipped_duplicates: number
  created_exercises: number
  warnings: ImportWarning[]
}

export interface TrainingWeek {
  start: string // the Monday, YYYY-MM-DD
  workouts: number
  sets: number
  volume_lbs: number
  duration_seconds: number
  // Sets by muscle group.
  muscles: Record<string, number>
}

// One exercise's estimated best single over a range; `start` and `now` are the ends of `points`.
export interface Lift {
  exercise_id: number
  name: string
  workouts: number
  start: number
  now: number
  points: { day: string; est_1rm: number }[]
}

// 52 weeks, oldest first, the last holding today. A range is its last 4, 12 or 52 weeks.
export interface TrainingProgress {
  weeks: TrainingWeek[]
  lifts_4: Lift[]
  lifts_12: Lift[]
  lifts_52: Lift[]
}

// A food with the amount it was last had. Log it by sending these fields as a new entry.
export interface FoodPortion {
  name: string
  brand?: string
  meal?: FoodLog['meal']
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber: number
  servings: number
  serving_size?: string
  serving_quantity?: number
  serving_unit?: 'g' | 'ml'
  barcode?: string
  image_url?: string
}

export interface UsualFoodAnswer {
  // Whose answer this is: check it before keeping or showing a copy.
  user_id: number
  date: string
  hour: number
  usual: FoodPortion[]
  yesterday: FoodPortion[]
  // Foods written by hand, newest used first.
  own: (FoodPortion & { id: number })[]
}

export interface UpdateWorkoutInfoRequest {
  name?: string
  notes?: string
  duration?: number // seconds
  started_at?: string
  tz_offset_minutes?: number
}

export type UpdateWorkoutSetRequest = Partial<Pick<Set, 'reps' | 'weight' | 'duration' | 'distance' | 'rpe' | 'is_warmup'>>

// `set_number` is the place among the exercise's sets, from 1; leave out to add at the end.
// An Undo of a removal needs a new client_id: a removed one adds nothing.
export type AddWorkoutSetRequest = UpdateWorkoutSetRequest & { client_id?: string; set_number?: number }

// The sets of the one exercise a change touched. 0 and no sets when the set was already gone.
export interface WorkoutSets {
  workout_id: number
  workout_exercise_id: number
  sets: Set[]
}

export interface BestLift {
  weight: number // lbs
  reps: number
  day: string // YYYY-MM-DD
}

// One exercise's sets really lifted. `bodyweight` and `best_set` are what isBest takes as `known`.
export interface ExerciseBests {
  exercise_id: number
  name: string
  // As on Exercise.
  catalog_name?: string
  is_custom?: boolean
  equipment: string
  bodyweight: boolean
  best_set: BestLift | null
  heaviest: number // the most weight ever, at any reps
  // Best of the 4 weeks up to the day, and of the 4 weeks around 4, 12 and 52 weeks before it.
  // Absent when nothing was lifted then.
  now?: BestLift
  ago_4?: BestLift
  ago_12?: BestLift
  ago_52?: BestLift
  // Working sets with reps in the last 4, 12 and 52 weeks up to the day.
  sets_4: number
  sets_12: number
  sets_52: number
}

// Exercises never logged with reps are absent.
export interface BestsAnswer {
  user_id: number
  date: string
  exercises: ExerciseBests[]
}

export interface WorkoutSummary {
  id: number
  name: string
  day: string
  duration: number // seconds
  program_id?: number
  program_day_id?: number
  // Working sets of each exercise in the order done; distance work is only in the cardio totals, and
  // those hold nothing else (no timed hold).
  exercises: { exercise_id: number; sets: number }[]
  volume_lbs: number
  cardio_seconds?: number
  cardio_meters?: number
  // Sets that beat everything done before this workout; one an exercise at most.
  bests: { exercise_id: number; name: string; set_id: number; weight: number; reps: number }[]
  // Each exercise with its best set, in the order done. Absent from older servers.
  lifts?: SummaryLift[]
}

export interface SummaryLift {
  exercise_id: number
  name: string
  best: { reps: number; weight: number; duration: number; distance: number }
}

export interface ProgramRounds {
  rounds: {
    began: string
    current: boolean
    // Oldest first. `program_day_id` is null for a workout that names no day any more.
    // `covered_day_ids`: every day it stood for, when it was one of a changed week.
    workouts: { workout_id: number; program_day_id: number | null; day: string; covered_day_ids?: number[] }[]
  }[]
  more: boolean
}
