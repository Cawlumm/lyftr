package stores_test

// The plan rules the phone carries, held equal over series of requests: each step goes through the
// real handlers on a test database, and the state afterwards is one line of text. The Jest half,
// which does the same with the phone's functions, is packages/shared/src/phone/cases/series.ts.
//
//	go test ./stores -run TestSharedCases -write-cases   # answers again
//	go test ./stores -run PhoneSeriesGenerate -gen-cases # inputs and answers again

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/middleware"
	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/gin-gonic/gin"
)

type seriesInput struct {
	Exercises []string `json:"exercises"` // "id|tracking type"
	Steps     []string `json:"steps"`     // one seriesStep each, as JSON
}

type seriesStep struct {
	Op      string          `json:"op"`
	Program int64           `json:"program,omitempty"`
	Workout int64           `json:"workout,omitempty"`
	Edit    *seriesEdit     `json:"edit,omitempty"`
	Request json.RawMessage `json:"request,omitempty"`
	Accept  []int64         `json:"accept,omitempty"`
	Dismiss []int64         `json:"dismiss,omitempty"`
	Days    int             `json:"days,omitempty"`
}

type seriesEdit struct {
	Type      string          `json:"type"`
	DayID     int64           `json:"dayId,omitempty"`
	RowID     int64           `json:"rowId,omitempty"`
	IDs       []int64         `json:"ids,omitempty"`
	Name      *string         `json:"name,omitempty"`
	Notes     *string         `json:"notes,omitempty"`
	IsRestDay *bool           `json:"is_rest_day,omitempty"`
	Data      json.RawMessage `json:"data,omitempty"`
	Exercises json.RawMessage `json:"exercises,omitempty"`
}

var seriesExercises = []string{"1|weight_reps", "2|weight_reps", "3|weight_reps", "4|weight_reps", "5|reps", "6|time"}

type world struct {
	t        *testing.T
	db       *sql.DB
	uid      int64
	router   *gin.Engine
	programs []int64   // the ones that exist
	now      time.Time // as cases/series.ts counts it: a second a request, and the waits
}

func newWorld(t *testing.T, exercises []string) *world {
	t.Helper()
	conn := stores.PhoneTestDB(t)
	conn.SetMaxOpenConns(1)
	res, err := conn.Exec(`INSERT INTO users (email, password_hash) VALUES ('series@example.com', 'x')`)
	if err != nil {
		t.Fatal(err)
	}
	w := &world{t: t, db: conn, now: time.Date(2026, 5, 1, 12, 0, 0, 0, time.UTC)}
	w.uid, _ = res.LastInsertId()
	for _, e := range exercises {
		id, tracking, _ := strings.Cut(e, "|")
		if _, err := conn.Exec(`INSERT INTO exercises (id, slug, name, tracking_type) VALUES (?, ?, ?, ?)`, id, "e"+id, "Exercise "+id, tracking); err != nil {
			t.Fatal(err)
		}
	}
	h := controllers.NewHandler(stores.New(conn))
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(func(c *gin.Context) { c.Set(middleware.UserIDKey, w.uid) })
	r.GET("/programs/:id", h.GetProgram)
	r.GET("/programs/:id/rounds", h.GetProgramRounds)
	r.POST("/programs", h.CreateProgram)
	r.PUT("/programs/:id", h.UpdateProgram)
	r.DELETE("/programs/:id", h.DeleteProgram)
	r.PATCH("/programs/:id", h.UpdateProgramInfo)
	r.PUT("/programs/:id/day-order", h.OrderProgramDays)
	r.POST("/programs/:id/days", h.AddProgramDay)
	r.PATCH("/programs/:id/days/:dayId", h.UpdateProgramDay)
	r.DELETE("/programs/:id/days/:dayId", h.RemoveProgramDay)
	r.POST("/programs/:id/days/:dayId/restore", h.RestoreProgramDay)
	r.PUT("/programs/:id/days/:dayId/order", h.OrderProgramExercises)
	r.POST("/programs/:id/days/:dayId/exercises", h.AddProgramExercises)
	r.PATCH("/programs/:id/days/:dayId/exercises/:exId", h.UpdateProgramExercise)
	r.DELETE("/programs/:id/days/:dayId/exercises/:exId", h.RemoveProgramExercise)
	r.POST("/programs/:id/days/:dayId/exercises/:exId/restore", h.RestoreProgramExercise)
	r.POST("/programs/:id/suggestions/resolve", h.ResolveSuggestions)
	r.POST("/workouts", h.CreateWorkout)
	r.PATCH("/workouts/:id", h.UpdateWorkoutInfo)
	r.DELETE("/workouts/:id", h.DeleteWorkout)
	w.router = r
	return w
}

// call makes a request and reads the answer into out; a refusal comes back as "!CODE status params".
func (w *world) call(method, path string, body, out any) string {
	w.t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			w.t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	w.router.ServeHTTP(rec, req)
	var answer struct {
		Data   json.RawMessage `json:"data"`
		Code   string          `json:"code"`
		Params map[string]any  `json:"params"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &answer); err != nil {
		w.t.Fatalf("%s %s: %d %s", method, path, rec.Code, rec.Body)
	}
	if rec.Code >= http.StatusInternalServerError {
		w.t.Fatalf("%s %s: %d %s", method, path, rec.Code, rec.Body)
	}
	if rec.Code >= http.StatusBadRequest {
		refused := fmt.Sprintf("!%s %d", answer.Code, rec.Code)
		if answer.Params != nil {
			refused += " " + text(answer.Params)
		}
		return refused
	}
	if out != nil {
		if err := json.Unmarshal(answer.Data, out); err != nil {
			w.t.Fatal(err)
		}
	}
	return ""
}

// stepResult is what a step's own answer said, besides the state it left.
type stepResult struct {
	refused     string
	change      *models.ProgramChange
	progression *models.ProgressionResult
}

func (w *world) do(s seriesStep) stepResult {
	w.t.Helper()
	program := fmt.Sprintf("/programs/%d", s.Program)
	var r stepResult
	w.now = w.now.Add(time.Second)
	switch s.Op {
	case "create":
		var p models.Program
		if r.refused = w.call("POST", "/programs", s.Request, &p); r.refused == "" {
			w.programs = append(w.programs, p.ID)
			// The server stamps its own clock, which no case can hold.
			w.exec(`UPDATE programs SET created_at = ? WHERE id = ?`, w.now, p.ID)
		}
	case "replace":
		r.refused = w.call("PUT", program, s.Request, nil)
	case "delete_program":
		if r.refused = w.call("DELETE", program, nil, nil); r.refused == "" {
			w.programs = slices.DeleteFunc(w.programs, func(id int64) bool { return id == s.Program })
		}
	case "edit":
		var c models.ProgramChange
		if r.refused = w.edit(program, *s.Edit, &c); r.refused == "" {
			r.change = &c
		}
	case "workout":
		var made models.Workout
		r.refused = w.call("POST", "/workouts", s.Request, &made)
		r.progression = made.Progression
	case "move":
		r.refused = w.call("PATCH", fmt.Sprintf("/workouts/%d", s.Workout), s.Request, nil)
	case "delete_workout":
		r.refused = w.call("DELETE", fmt.Sprintf("/workouts/%d", s.Workout), nil, nil)
	case "resolve":
		r.refused = w.call("POST", program+"/suggestions/resolve", map[string]any{"accept": s.Accept, "dismiss": s.Dismiss}, nil)
	case "no_offset": // as a workout from before the offset was stored
		w.exec(`UPDATE workouts SET tz_offset_minutes = NULL WHERE id = ?`, s.Workout)
	case "wait":
		w.now = w.now.AddDate(0, 0, s.Days)
		for _, table := range []string{"program_days", "program_exercises"} {
			w.exec(`UPDATE `+table+` SET removed_at = strftime('%Y-%m-%d %H:%M:%f', removed_at, ?) WHERE removed_at IS NOT NULL`,
				fmt.Sprintf("-%d days", s.Days))
		}
	default:
		w.t.Fatalf("unknown step %q", s.Op)
	}
	return r
}

func text(v any) string {
	raw, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return string(raw)
}

func (w *world) exec(query string, args ...any) {
	w.t.Helper()
	if _, err := w.db.Exec(query, args...); err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) edit(program string, e seriesEdit, out *models.ProgramChange) string {
	day := fmt.Sprintf("%s/days/%d", program, e.DayID)
	row := fmt.Sprintf("%s/exercises/%d", day, e.RowID)
	switch e.Type {
	case "updateInfo":
		return w.call("PATCH", program, map[string]any{"name": e.Name, "notes": e.Notes}, out)
	case "orderDays":
		return w.call("PUT", program+"/day-order", map[string]any{"ids": e.IDs}, out)
	case "addDay":
		return w.call("POST", program+"/days", e.Data, out)
	case "updateDay":
		return w.call("PATCH", day, map[string]any{"name": e.Name, "is_rest_day": e.IsRestDay}, out)
	case "removeDay":
		// The order of removals is kept to the thousandth of a second.
		defer time.Sleep(2 * time.Millisecond)
		return w.call("DELETE", day, nil, out)
	case "restoreDay":
		return w.call("POST", day+"/restore", nil, out)
	case "addExercises":
		return w.call("POST", day+"/exercises", e.Data, out)
	case "updateExercise":
		return w.call("PATCH", row, e.Data, out)
	case "removeExercise":
		defer time.Sleep(2 * time.Millisecond)
		return w.call("DELETE", row, nil, out)
	case "restoreExercise":
		return w.call("POST", row+"/restore", nil, out)
	case "orderExercises":
		return w.call("PUT", day+"/order", map[string]any{"exercises": e.Exercises}, out)
	}
	w.t.Fatalf("unknown edit %q", e.Type)
	return ""
}

func (w *world) program(id int64) models.Program {
	w.t.Helper()
	var p models.Program
	if code := w.call("GET", fmt.Sprintf("/programs/%d", id), nil, &p); code != "" {
		w.t.Fatal(code)
	}
	return p
}

func ids(list []int64) string {
	out := make([]string, len(list))
	for i, id := range list {
		out[i] = strconv.FormatInt(id, 10)
	}
	return strings.Join(out, ",")
}

func num(f float64) string { return strconv.FormatFloat(f, 'f', -1, 64) }

func setLine(at int, s models.ProgramSet) string {
	line := fmt.Sprintf("%d:%dx%s", s.ID, s.TargetReps, num(s.TargetWeight))
	if s.SetNumber != at+1 {
		line += fmt.Sprintf("#%d", s.SetNumber)
	}
	if s.TargetDuration != 0 {
		line += fmt.Sprintf("+%ds", s.TargetDuration)
	}
	if s.TargetDistance != 0 {
		line += "+" + num(s.TargetDistance) + "m"
	}
	if s.SuggestedReps != nil {
		line += fmt.Sprintf("~%dx%s", *s.SuggestedReps, num(*s.SuggestedWeight))
		if s.SuggestedIsPR {
			line += "*"
		}
	}
	return line
}

func programLine(p models.Program) string {
	line := fmt.Sprintf("p%d %s|%s %s due=%d done=%s", p.ID, p.Name, p.Notes, p.CreatedAt.UTC().Format("01-02T15:04:05"), p.CurrentDayIndex, ids(p.DoneDayIDs))
	for i, d := range p.Days {
		line += fmt.Sprintf(";D%d %s", d.ID, d.Name)
		if d.OrderIndex != i {
			line += fmt.Sprintf(" o%d", d.OrderIndex)
		}
		if d.IsRestDay {
			line += " rest"
		}
		if d.ClientID != "" {
			line += " c" + d.ClientID[len(d.ClientID)-4:]
		}
		for j, ex := range d.Exercises {
			group := "-"
			if ex.SupersetGroup != nil {
				group = strconv.Itoa(*ex.SupersetGroup)
			}
			line += fmt.Sprintf(",E%d x%d r%d g%s", ex.ID, ex.ExerciseID, ex.RestSeconds, group)
			if ex.OrderIndex != j {
				line += fmt.Sprintf(" o%d", ex.OrderIndex)
			}
			if ex.ProgramDayID != d.ID {
				line += fmt.Sprintf(" d%d", ex.ProgramDayID)
			}
			if ex.Notes != "" {
				line += " " + ex.Notes
			}
			if ex.ClientID != "" {
				line += " c" + ex.ClientID[len(ex.ClientID)-4:]
			}
			if len(ex.Sets) > 20 {
				line += fmt.Sprintf(" %d sets", len(ex.Sets))
				continue
			}
			for i, s := range ex.Sets {
				line += " " + setLine(i, s)
			}
		}
	}
	return line
}

// links is what each workout keeps of its program: "-" no day, "x" a day dropped.
func (w *world) links() string {
	w.t.Helper()
	rows, err := w.db.Query(`SELECT id, COALESCE(program_id, 0), program_day_id, program_day_dropped FROM workouts ORDER BY id`)
	if err != nil {
		w.t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var id, pid int64
		var day sql.NullInt64
		var dropped bool
		if err := rows.Scan(&id, &pid, &day, &dropped); err != nil {
			w.t.Fatal(err)
		}
		at := "-"
		if day.Valid {
			at = strconv.FormatInt(day.Int64, 10)
		}
		if dropped {
			at += "x"
		}
		out = append(out, fmt.Sprintf("w%d=%d/%s", id, pid, at))
	}
	if err := rows.Err(); err != nil {
		w.t.Fatal(err)
	}
	return strings.Join(out, " ")
}

// A probe says what one rule's cases compare after a step.
type probe func(w *world, s seriesStep, r stepResult) string

func (w *world) every(of func(id int64) string) string {
	out := make([]string, len(w.programs))
	for i, id := range w.programs {
		out[i] = of(id)
	}
	return strings.Join(out, " ; ")
}

var probes = map[string]probe{
	"nextDay": func(w *world, _ seriesStep, _ stepResult) string {
		return w.every(func(id int64) string {
			p := w.program(id)
			return fmt.Sprintf("p%d due=%d done=%s", id, p.CurrentDayIndex, ids(p.DoneDayIDs))
		})
	},
	"programRounds": func(w *world, _ seriesStep, _ stepResult) string {
		return w.every(func(id int64) string {
			line := fmt.Sprintf("p%d", id)
			for _, page := range [][2]int{{12, 0}, {1, 1}} {
				var got stores.Rounds
				if code := w.call("GET", fmt.Sprintf("/programs/%d/rounds?limit=%d&offset=%d", id, page[0], page[1]), nil, &got); code != "" {
					w.t.Fatal(code)
				}
				if page[1] > 0 {
					line += " | page2"
				}
				for _, round := range got.Rounds {
					line += " [" + round.Began
					if round.Current {
						line += " now"
					}
					for _, wo := range round.Workouts {
						day := "-"
						if wo.DayID != nil {
							day = strconv.FormatInt(*wo.DayID, 10)
						}
						line += fmt.Sprintf(" %d/%s@%s", wo.WorkoutID, day, wo.Day[5:])
					}
					line += "]"
				}
				if got.More {
					line += " more"
				}
			}
			return line
		})
	},
	"programChange": func(w *world, s seriesStep, r stepResult) string {
		var out []string
		if c := r.change; c != nil {
			var changed []string
			for _, d := range c.Days {
				changed = append(changed, fmt.Sprintf("%d:%d", d.ID, d.OrderIndex))
			}
			out = append(out, fmt.Sprintf("answer %s|%s due=%d done=%s days=%s changed=%s",
				c.Name, c.Notes, c.CurrentDayIndex, ids(c.DoneDayIDs), ids(c.DayIDs), strings.Join(changed, ",")))
		}
		if slices.Contains(w.programs, s.Program) {
			out = append(out, programLine(w.program(s.Program)))
		} else if s.Op == "create" && r.refused == "" {
			out = append(out, programLine(w.program(w.programs[len(w.programs)-1])))
		}
		return strings.Join(append(out, w.links()), " || ")
	},
	"suggestedTargets": func(w *world, _ seriesStep, r stepResult) string {
		var out []string
		if p := r.progression; p != nil {
			out = append(out, fmt.Sprintf("staged %d p%d %s pr=%t", p.Count, p.ProgramID, p.ProgramName, p.IsPR))
		}
		return strings.Join(append(out, w.every(func(id int64) string {
			line := fmt.Sprintf("p%d", id)
			for _, d := range w.program(id).Days {
				line += ";"
				for _, ex := range d.Exercises {
					for i, s := range ex.Sets {
						line += " " + setLine(i, s)
					}
				}
			}
			return line
		})), " || ")
	},
	"workoutLink": func(w *world, _ seriesStep, _ stepResult) string { return w.links() },
}

// play runs one step and says what the rule's cases compare: "=" when it is what the last step left.
func (w *world) play(rule, raw string, last *string) string {
	w.t.Helper()
	var s seriesStep
	if err := json.Unmarshal([]byte(raw), &s); err != nil {
		w.t.Fatal(err)
	}
	r := w.do(s)
	if r.refused != "" {
		return r.refused
	}
	line := probes[rule](w, s, r)
	if line == *last {
		return "="
	}
	*last = line
	return line
}

func runSeries(t *testing.T, rule string) {
	stores.RunSharedCases(t, rule, func(t *testing.T, in seriesInput) []string {
		w := newWorld(t, in.Exercises)
		var last string
		out := []string{}
		for _, raw := range in.Steps {
			out = append(out, w.play(rule, raw, &last))
		}
		return out
	})
}

func TestSharedCases_nextDay(t *testing.T)          { runSeries(t, "nextDay") }
func TestSharedCases_programRounds(t *testing.T)    { runSeries(t, "programRounds") }
func TestSharedCases_programChange(t *testing.T)    { runSeries(t, "programChange") }
func TestSharedCases_suggestedTargets(t *testing.T) { runSeries(t, "suggestedTargets") }
func TestSharedCases_workoutLink(t *testing.T)      { runSeries(t, "workoutLink") }
