package controllers

// The food rules, for the phone to answer alike (packages/shared/src/phone/foodDiary.ts,
// foodLists.ts, foodOutside.ts). Every step of a case is a request to the real handler on a fresh
// database; the Jest tests make the same steps with the phone's functions.
//
// Ids are the order rows were made in, as the phone's own numbers never come back either.

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/sharedcases"
	"github.com/gin-gonic/gin"
)

type foodStep struct {
	Op      string         `json:"op"`
	ID      int            `json:"id"`
	Date    string         `json:"date"`
	Hour    int            `json:"hour"`
	Days    string         `json:"days"`
	Req     map[string]any `json:"req"`
	Workout *struct {
		StartedAt string `json:"started_at"`
		Offset    *int   `json:"tz_offset_minutes"`
	} `json:"workout"`
}

// The kinds of row, their table and the ids they were made with.
type foodIDs struct {
	table string
	real  []int64
}

func (ids *foodIDs) of(n int) int64 {
	if n < 1 || n > len(ids.real) {
		return 999999
	}
	return ids.real[n-1]
}

func (ids *foodIDs) number(t *testing.T, real int64) int {
	t.Helper()
	for i, id := range ids.real {
		if id == real {
			return i + 1
		}
	}
	ids.real = append(ids.real, real)
	return len(ids.real)
}

func (ids *foodIDs) collect(t *testing.T, uid int64) {
	t.Helper()
	rows, err := db.DB.Query(`SELECT id FROM `+ids.table+` WHERE user_id = ? ORDER BY id`, uid)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		ids.number(t, id)
	}
}

// relativeDay writes "day-3" as the date three days before today, and back.
func relativeDay(v string, today time.Time) string {
	n, ok := strings.CutPrefix(v, "day")
	if !ok {
		return v
	}
	d, _ := strconv.Atoi(n)
	return today.AddDate(0, 0, d).Format("2006-01-02")
}

func runFoodSteps(t *testing.T, steps []foodStep) []any {
	t.Helper()
	setupTestDB(t)
	uid := createTestUser(t)
	today := time.Now().UTC()
	logs := &foodIDs{table: "food_logs"}
	saved := &foodIDs{table: "saved_foods"}
	own := &foodIDs{table: "own_foods"}

	// The row as the phone holds it, without what only a server has.
	row := func(ids *foodIDs, v map[string]any) map[string]any {
		if id, ok := v["id"].(float64); ok {
			v["id"] = ids.number(t, int64(id))
		}
		delete(v, "user_id")
		delete(v, "created_at")
		return v
	}
	answers := []any{}
	for _, step := range steps {
		var handle gin.HandlerFunc
		var params gin.Params
		query := ""
		ids := logs
		id := func(of *foodIDs) { params = gin.Params{{Key: "id", Value: fmt.Sprint(of.of(step.ID))}} }
		body := step.Req
		if day, ok := body["logged_on"].(string); ok && strings.HasPrefix(day, "day") {
			body = map[string]any{}
			for k, v := range step.Req {
				body[k] = v
			}
			body["logged_on"] = relativeDay(day, today)
		}
		switch step.Op {
		case "log":
			handle = th.LogFood
		case "update":
			handle = th.UpdateFoodLog
			id(logs)
		case "delete":
			handle = th.DeleteFoodLog
			id(logs)
		case "get":
			handle = th.GetFoodLog
			id(logs)
		case "list":
			handle = th.ListFoodLogs
			query = "?date=" + step.Date
		case "stats":
			handle = th.GetDailyStats
			query = "?date=" + step.Date
		case "history":
			handle = th.GetFoodHistory
			query = "?days=" + step.Days
		case "workout":
			at, err := time.Parse(time.RFC3339, step.Workout.StartedAt)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := db.DB.Exec(`INSERT INTO workouts (user_id, name, started_at, tz_offset_minutes) VALUES (?, 'w', ?, ?)`, uid, at.UTC(), step.Workout.Offset); err != nil {
				t.Fatal(err)
			}
			answers = append(answers, nil)
			continue
		case "usual":
			handle = th.GetUsualFood
			query = fmt.Sprintf("?date=%s&hour=%d", step.Date, step.Hour)
		case "saved":
			handle = th.ListSavedFoods
			ids = saved
		case "save":
			handle = th.CreateSavedFood
			ids = saved
		case "unsave":
			handle = th.DeleteSavedFood
			ids = saved
			id(saved)
		case "deleteOwn":
			handle = th.DeleteOwnFood
			ids = own
			id(own)
		default:
			t.Fatalf("op %q", step.Op)
		}

		c, w := newContext(uid, "POST", "/"+query, body)
		c.Params = params
		handle(c)
		logs.collect(t, uid)
		own.collect(t, uid)
		var got struct {
			Data   any            `json:"data"`
			Code   string         `json:"code"`
			Params map[string]any `json:"params"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		if w.Code >= 300 {
			refused := map[string]any{"status": w.Code, "code": got.Code}
			if len(got.Params) > 0 {
				refused["params"] = got.Params
			}
			answers = append(answers, refused)
			continue
		}
		answer := map[string]any{"status": w.Code}
		switch data := got.Data.(type) {
		case []any:
			for _, v := range data {
				m := v.(map[string]any)
				if step.Op == "history" {
					day, err := time.Parse("2006-01-02", m["date"].(string))
					if err != nil {
						t.Fatal(err)
					}
					m["date"] = fmt.Sprintf("day%+d", int(day.Sub(today.Truncate(24*time.Hour)).Hours()/24))
					continue
				}
				row(ids, m)
			}
			answer["data"] = data
		case map[string]any:
			switch step.Op {
			case "usual":
				delete(data, "user_id")
				for _, v := range data["own"].([]any) {
					row(own, v.(map[string]any))
				}
			case "log", "update":
				// A day written from today is named by the real today: the history says it, not this.
				if day, ok := step.Req["logged_on"].(string); ok && strings.HasPrefix(day, "day") {
					answers = append(answers, answer)
					continue
				}
				// What the answer does not name: the offset kept with the row.
				var offset int
				if err := db.DB.QueryRow(`SELECT tz_offset_minutes FROM food_logs WHERE id = ?`, int64(data["id"].(float64))).Scan(&offset); err != nil {
					t.Fatal(err)
				}
				answer["offset"] = offset
				row(logs, data)
			case "get", "save":
				row(ids, data)
			}
			answer["data"] = data
		}
		answers = append(answers, answer)
	}
	return answers
}

func TestSharedCases_foodDiary(t *testing.T) {
	type input struct {
		Actions []foodStep `json:"actions"`
	}
	sharedcases.Run(t, "foodDiary", func(t *testing.T, in input) []any { return runFoodSteps(t, in.Actions) })
}

func TestSharedCases_foodLists(t *testing.T) {
	type input struct {
		Actions []foodStep `json:"actions"`
	}
	sharedcases.Run(t, "foodLists", func(t *testing.T, in input) []any { return runFoodSteps(t, in.Actions) })
}

// The food database, played from a case: no request leaves the test.
type playedOFF struct {
	status     int
	body       string
	fail       bool
	url, agent string
}

func (p *playedOFF) RoundTrip(r *http.Request) (*http.Response, error) {
	p.url, p.agent = r.URL.String(), r.Header.Get("User-Agent")
	if p.fail {
		return nil, errors.New("no route")
	}
	return &http.Response{StatusCode: p.status, Body: io.NopCloser(strings.NewReader(p.body)), Header: http.Header{}, Request: r}, nil
}

func TestSharedCases_foodOutside(t *testing.T) {
	type input struct {
		Kind   string          `json:"kind"` // "search" or "barcode"
		Q      string          `json:"q"`
		Code   string          `json:"code"`
		Lang   string          `json:"lang"`
		Limit  int             `json:"limit"`
		Status int             `json:"status"`
		Body   json.RawMessage `json:"body"` // what the database answers
		Text   string          `json:"text"` // or an answer that is no JSON
		Fail   bool            `json:"fail"` // or none at all
	}
	type answer struct {
		URL    string `json:"url,omitempty"`
		Agent  string `json:"agent,omitempty"`
		Status int    `json:"status"`
		Code   string `json:"code,omitempty"`
		Data   any    `json:"data,omitempty"`
	}
	setupTestDB(t)
	uid := createTestUser(t)
	transport := offClient.Transport
	t.Cleanup(func() { offClient.Transport = transport })
	sharedcases.Run(t, "foodOutside", func(t *testing.T, in input) answer {
		off := &playedOFF{status: in.Status, body: string(in.Body) + in.Text, fail: in.Fail}
		offClient.Transport = off
		query := "/?locale=" + in.Lang
		handle := th.LookupBarcode
		if in.Kind == "search" {
			handle = th.SearchFood
			query += "&q=" + url.QueryEscape(in.Q)
			if in.Limit != 0 {
				query += fmt.Sprint("&limit=", in.Limit)
			}
		}
		c, w := newContext(uid, "GET", query, nil)
		c.Params = gin.Params{{Key: "code", Value: in.Code}}
		handle(c)
		var got struct {
			Data any    `json:"data"`
			Code string `json:"code"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		return answer{URL: off.url, Agent: off.agent, Status: w.Code, Code: got.Code, Data: got.Data}
	})
}
