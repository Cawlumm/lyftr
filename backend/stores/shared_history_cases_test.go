package stores

// The history rules' cases (packages/shared/src/phone). The documents of a case are put into a
// test database under their own numbers, and the answers are what the stores then say.

import (
	"database/sql"
	"errors"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
)

type caseWorkout struct {
	models.Workout
	ProgramID    *int64 `json:"program_id"`
	ProgramDayID *int64 `json:"program_day_id"`
}

// caseStore is a database holding the workouts, under one person with the number 1.
func caseStore(t *testing.T, workouts []caseWorkout) (*sql.DB, *WorkoutStore) {
	t.Helper()
	conn := testDB(t)
	uid := newUser(t, conn, "cases@example.com")
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := conn.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	for _, w := range workouts {
		if w.ProgramID != nil {
			exec(`INSERT OR IGNORE INTO programs (id, user_id, name) VALUES (?, ?, 'p')`, *w.ProgramID, uid)
		}
		if w.ProgramDayID != nil {
			exec(`INSERT OR IGNORE INTO program_days (id, program_id, order_index) VALUES (?, ?, 0)`, *w.ProgramDayID, *w.ProgramID)
		}
		exec(`INSERT INTO workouts (id, user_id, name, duration, started_at, tz_offset_minutes, program_id, program_day_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			w.ID, uid, w.Name, w.Duration, w.StartedAt.UTC(), w.TZOffsetMinutes, w.ProgramID, w.ProgramDayID)
		for _, we := range w.Exercises {
			e := we.Exercise
			// An exercise sent under a translated name is stored under the English one.
			var owner *int64
			if e.IsCustom {
				owner = &uid
			}
			exec(`INSERT OR IGNORE INTO exercises (id, name, muscle_group, category, equipment, tracking_type, owner_user_id) VALUES (?, ?, 'chest', 'strength', ?, ?, ?)`,
				we.ExerciseID, orDefault(e.CatalogName, e.Name), e.Equipment, orDefault(e.TrackingType, TrackingWeightReps), owner)
			if e.CatalogName != "" {
				exec(`INSERT OR IGNORE INTO exercise_translations (exercise_id, locale, name) VALUES (?, 'es', ?)`, we.ExerciseID, e.Name)
			}
			exec(`INSERT INTO workout_exercises (id, workout_id, exercise_id, order_index, superset_group) VALUES (?, ?, ?, ?, ?)`,
				we.ID, w.ID, we.ExerciseID, we.OrderIndex, we.SupersetGroup)
			for _, s := range we.Sets {
				exec(`INSERT INTO sets (id, workout_exercise_id, set_number, reps, weight, duration, distance, is_warmup) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
					s.ID, we.ID, s.SetNumber, s.Reps, s.Weight, s.Duration, s.Distance, s.IsWarmup)
			}
		}
	}
	return conn, NewWorkoutStore(conn)
}

func orDefault(v, fallback string) string {
	if v == "" {
		return fallback
	}
	return v
}

func must[T any](t *testing.T) func(T, error) T {
	return func(v T, err error) T {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
}

func daysBefore(t *testing.T, today string, n int) string {
	t.Helper()
	return must[time.Time](t)(time.Parse("2006-01-02", today)).AddDate(0, 0, -n).Format("2006-01-02")
}

func TestSharedCases_workoutSummaries(t *testing.T) {
	type filter struct {
		From     string `json:"from"`
		To       string `json:"to"`
		Q        string `json:"q"`
		BeforeID int64  `json:"before_id"`
		Before   string `json:"before"`
		Limit    int    `json:"limit"`
		Offset   int    `json:"offset"`
	}
	type query struct {
		Filter *filter `json:"filter"`
		ID     int64   `json:"id"`
	}
	type input struct {
		Workouts []caseWorkout `json:"workouts"`
		Queries  []query       `json:"queries"`
	}
	runSharedCases(t, "workoutSummaries", func(t *testing.T, in input) []any {
		_, s := caseStore(t, in.Workouts)
		out := []any{}
		for _, q := range in.Queries {
			if q.Filter == nil {
				one, err := s.Summary(1, q.ID, "en")
				if errors.Is(err, sql.ErrNoRows) {
					out = append(out, nil)
					continue
				}
				out = append(out, must[WorkoutSummary](t)(one, err))
				continue
			}
			f := q.Filter
			limit := f.Limit
			if limit == 0 {
				limit = 50
			}
			out = append(out, must[[]WorkoutSummary](t)(s.Summaries(1, SummaryFilter{
				From: f.From, To: f.To, Query: f.Q, BeforeID: f.BeforeID, Before: f.Before, Limit: limit, Offset: f.Offset,
			}, "en")))
		}
		return out
	})
}

// caseSeries is many workouts of one exercise written short: one every `every_hours`, the sets
// taken in turn. exerciseHistory.test.ts spreads it out the same way.
type caseSeries struct {
	Count      int            `json:"count"`
	From       time.Time      `json:"from"`
	EveryHours int            `json:"every_hours"`
	Offset     *int           `json:"tz_offset_minutes"`
	Sets       [][]HistorySet `json:"sets"`
}

func (c caseSeries) workouts(e models.Exercise) []caseWorkout {
	var out []caseWorkout
	for i := range c.Count {
		n := int64(i + 1)
		var sets []models.Set
		for j, s := range c.Sets[i%len(c.Sets)] {
			sets = append(sets, models.Set{ID: n*10 + int64(j), SetNumber: j + 1, Reps: s.Reps, Weight: s.Weight})
		}
		out = append(out, caseWorkout{Workout: models.Workout{
			ID: n, Name: "Day", StartedAt: c.From.Add(time.Duration(i*c.EveryHours) * time.Hour), TZOffsetMinutes: c.Offset,
			Exercises: []models.WorkoutExercise{{ID: n, ExerciseID: e.ID, Exercise: e, Sets: sets}},
		}})
	}
	return out
}

func TestSharedCases_exerciseHistory(t *testing.T) {
	type query struct {
		Op     string `json:"op"`
		Today  string `json:"today"`
		Days   int    `json:"days"`
		Offset int    `json:"offset"`
		Limit  int    `json:"limit"`
	}
	type input struct {
		Exercise models.Exercise `json:"exercise"`
		Workouts []caseWorkout   `json:"workouts"`
		Series   *caseSeries     `json:"series"`
		Queries  []query         `json:"queries"`
	}
	type shape struct {
		Bucket string `json:"bucket"`
		Points int    `json:"points"`
	}
	runSharedCases(t, "exerciseHistory", func(t *testing.T, in input) []any {
		workouts := in.Workouts
		if in.Series != nil {
			workouts = in.Series.workouts(in.Exercise)
		}
		conn, s := caseStore(t, workouts)
		// An exercise nobody logged still has its equipment.
		if _, err := conn.Exec(`INSERT OR IGNORE INTO exercises (id, name, equipment) VALUES (?, ?, ?)`,
			in.Exercise.ID, in.Exercise.Name, in.Exercise.Equipment); err != nil {
			t.Fatal(err)
		}
		out := []any{}
		for _, q := range in.Queries {
			switch q.Op {
			case "summary":
				out = append(out, must[ExerciseSummary](t)(s.ExerciseSummary(1, in.Exercise.ID, RangeCutoffs{
					D30: daysBefore(t, q.Today, 30), D90: daysBefore(t, q.Today, 90), D365: daysBefore(t, q.Today, 365),
				})))
			case "progress", "shape":
				since := ""
				if q.Days > 0 {
					since = daysBefore(t, q.Today, q.Days)
				}
				p := must[ExerciseProgress](t)(s.ExerciseProgress(1, in.Exercise.ID, since))
				if q.Op == "shape" {
					out = append(out, shape{p.Bucket, len(p.Points)})
					continue
				}
				out = append(out, p)
			case "workouts":
				limit := q.Limit
				if limit == 0 {
					limit = 20
				}
				out = append(out, must[[]ExerciseWorkoutEntry](t)(s.ExerciseWorkouts(1, in.Exercise.ID, q.Offset, limit)))
			default:
				t.Fatalf("op %q", q.Op)
			}
		}
		return out
	})
}

func TestSharedCases_bests(t *testing.T) {
	type input struct {
		Date     string        `json:"date"`
		Locale   string        `json:"locale"`
		Workouts []caseWorkout `json:"workouts"`
	}
	runSharedCases(t, "bests", func(t *testing.T, in input) Bests {
		_, s := caseStore(t, in.Workouts)
		return must[Bests](t)(s.Bests(1, in.Date, orDefault(in.Locale, "en")))
	})
}

func TestSharedCases_lastTimes(t *testing.T) {
	type input struct {
		Workouts []caseWorkout `json:"workouts"`
	}
	type answer struct {
		UserID    int64      `json:"user_id"`
		Exercises []LastTime `json:"exercises"`
	}
	runSharedCases(t, "lastTimes", func(t *testing.T, in input) answer {
		_, s := caseStore(t, in.Workouts)
		return answer{1, must[[]LastTime](t)(s.LastSets(1))}
	})
}

func TestSharedCases_weighIns(t *testing.T) {
	type action struct {
		Op     string                  `json:"op"`
		ID     int64                   `json:"id"`
		Req    models.LogWeightRequest `json:"req"`
		Today  string                  `json:"today"`
		Filter struct {
			From   *string `json:"from"`
			To     *string `json:"to"`
			Limit  int     `json:"limit"`
			Offset int     `json:"offset"`
		} `json:"filter"`
	}
	type input struct {
		Actions []action `json:"actions"`
	}
	type row struct {
		ID       int64     `json:"id"`
		Weight   float64   `json:"weight"`
		Notes    string    `json:"notes,omitempty"`
		LoggedAt time.Time `json:"logged_at"`
		LoggedOn string    `json:"logged_on"`
		ClientID string    `json:"client_id,omitempty"`
	}
	rowOf := func(w models.WeightLog) row {
		return row{w.ID, w.Weight, w.Notes, w.LoggedAt, w.LoggedOn, w.ClientID}
	}
	type saved struct {
		Status int    `json:"status"`
		Code   string `json:"code,omitempty"`
		Log    *row   `json:"log,omitempty"`
		Rows   []row  `json:"rows"`
	}
	type stats struct {
		Latest       float64 `json:"latest"`
		Starting     float64 `json:"starting"`
		Min          float64 `json:"min"`
		Max          float64 `json:"max"`
		Avg          float64 `json:"avg"`
		TotalEntries int     `json:"total_entries"`
		Change7d     float64 `json:"change_7d"`
		Change30d    float64 `json:"change_30d"`
	}
	runSharedCases(t, "weighIns", func(t *testing.T, in input) []any {
		conn := testDB(t)
		uid := newUser(t, conn, "weigh@example.com")
		s := NewWeightStore(conn)
		rows := func(f WeightFilter) []row {
			out := []row{}
			for _, w := range must[[]models.WeightLog](t)(s.List(uid, f)) {
				out = append(out, rowOf(w))
			}
			return out
		}
		out := []any{}
		for _, a := range in.Actions {
			a.Req.LoggedAt = a.Req.LoggedAt.UTC()
			after := func(status int, code string, w *models.WeightLog) {
				answer := saved{Status: status, Code: code, Rows: rows(WeightFilter{Limit: 90})}
				if w != nil {
					r := rowOf(*w)
					answer.Log = &r
				}
				out = append(out, answer)
			}
			switch a.Op {
			case "log":
				w, created, err := s.UpsertForDay(uid, a.Req, a.Req.LoggedOn)
				switch {
				case errors.Is(err, ErrEntryDeleted):
					after(410, "ENTRY_DELETED", nil)
				case err != nil:
					t.Fatal(err)
				case created:
					after(201, "", &w)
				default:
					after(200, "", &w)
				}
			case "update":
				w, err := s.Update(uid, a.ID, a.Req, a.Req.LoggedOn)
				switch {
				case errors.Is(err, sql.ErrNoRows):
					after(404, "ENTRY_NOT_FOUND", nil)
				case err != nil:
					t.Fatal(err)
				default:
					after(200, "", &w)
				}
			case "delete":
				if must[int64](t)(s.Delete(uid, a.ID)) == 0 {
					after(404, "ENTRY_NOT_FOUND", nil)
				} else {
					after(200, "", nil)
				}
			case "list":
				f := a.Filter
				limit := f.Limit
				if limit == 0 {
					limit = 90
				}
				out = append(out, rows(WeightFilter{Limit: limit, Offset: f.Offset, FromDay: f.From, ToDay: f.To}))
			case "stats":
				got := must[WeightStats](t)(s.Stats(uid, daysBefore(t, a.Today, 7), daysBefore(t, a.Today, 30)))
				out = append(out, stats{got.Latest, got.Starting, got.Min, got.Max, got.Avg, got.TotalEntries, got.Change7d, got.Change30d})
			default:
				t.Fatalf("op %q", a.Op)
			}
		}
		return out
	})
}
