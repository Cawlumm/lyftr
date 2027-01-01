package routes

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"

	"github.com/Cawlumm/lyftr-backend/config"
	"github.com/Cawlumm/lyftr-backend/controllers"
	"github.com/Cawlumm/lyftr-backend/db"
	"github.com/Cawlumm/lyftr-backend/stores"
	"github.com/gin-gonic/gin"
)

// This test is the guard behind "one account never sees or changes another's rows". It is
// driven by the router's own route table, so a route added without deciding how it treats a
// second tenant fails here until someone classifies it.

const (
	tenantAMarker = "TENANT-A-SECRET"
	tenantBMarker = "TENANT-B-OWN"
	tenantAEmail  = "tenant-a@example.com"
	tenantBEmail  = "tenant-b@example.com"
	apiPrefix     = "/api/v1"
)

// publicRoutes are outside the protected group on purpose. A new public route must be added
// here deliberately, which is the point.
var publicRoutes = map[string]string{
	"GET /health":                           "liveness probe",
	"GET /api/v1/info":                      "server probe, no account data",
	"GET /api/v1/media/exercise-thumbs/:id": "catalog thumbnails for <img>, which cannot send a token",
	"POST /api/v1/auth/register":            "creates an account",
	"POST /api/v1/auth/login":               "authenticates by credentials",
	"POST /api/v1/auth/refresh":             "authenticates by refresh token",
	"POST /api/v1/auth/logout":              "revokes the caller's own refresh token",
	"POST /api/v1/auth/password/forgot":     "answers the same for every address",
	"POST /api/v1/auth/password/reset":      "authenticates by a mailed code",
}

// tenantSeed is one account's rows, by the id each route addresses.
type tenantSeed struct {
	token, email, marker                          string
	workout, weight, food, saved, own             int64
	clientIDs                                     map[string]string // kind -> the client_id its row was created under
	exercise, exerciseB, program, day, programSet int64             // exercise: custom; exerciseB: a second custom one (merge target)
	programRow, workoutRow, set                   int64
}

// tenantRoute is a route that addresses a row by id. res names which of A's ids fills the
// path parameter; body builds a valid request so a refusal can only be about ownership.
type tenantRoute struct {
	res       string
	body      func(s *tenantSeed, catalog int64) any
	multipart bool
	want      int // status a foreign caller must get; 404 unless the route documents another
}

// allowlisted routes have no per-user row addressed by id. A GET is still called as B and its
// body scanned for A's data; a write with a body is still run as B and A's data compared.
type allowlisted struct {
	reason string
	body   func(catalog int64) any
	skip   bool // never called: needs the network, or only touches the caller's own login
}

func tenantRoutes() map[string]tenantRoute {
	workout := func(s *tenantSeed, cat int64) any { return workoutBody("hijack", cat) }
	program := func(s *tenantSeed, cat int64) any { return programBody("hijack", cat) }
	food := func(s *tenantSeed, cat int64) any { return foodBody("hijack") }
	return map[string]tenantRoute{
		"GET /api/v1/workouts/:id":         {res: "workout", want: 404},
		"GET /api/v1/workouts/:id/summary": {res: "workout", want: 404},
		"GET /api/v1/programs/:id/rounds":  {res: "program", want: 404},
		"PUT /api/v1/workouts/:id":         {res: "workout", body: workout, want: 404},
		"DELETE /api/v1/workouts/:id":      {res: "workout", want: 404},

		"PATCH /api/v1/workouts/:id":                     {res: "workout", body: func(*tenantSeed, int64) any { return map[string]any{"name": "hijack"} }, want: 404},
		"POST /api/v1/workouts/:id/exercises/:exId/sets": {res: "workout", body: func(*tenantSeed, int64) any { return map[string]any{"reps": 1} }, want: 404},
		"PATCH /api/v1/workouts/:id/sets/:setId":         {res: "workout", body: func(*tenantSeed, int64) any { return map[string]any{"reps": 1} }, want: 404},
		"DELETE /api/v1/workouts/:id/sets/:setId":        {res: "workout", want: 404},

		"GET /api/v1/weight/:id":    {res: "weight", want: 404},
		"PATCH /api/v1/weight/:id":  {res: "weight", body: func(*tenantSeed, int64) any { return map[string]any{"weight": 1.5, "notes": "hijack"} }, want: 404},
		"DELETE /api/v1/weight/:id": {res: "weight", want: 404},

		"GET /api/v1/food/:id":          {res: "food", want: 404},
		"PATCH /api/v1/food/:id":        {res: "food", body: food, want: 404},
		"DELETE /api/v1/food/:id":       {res: "food", want: 404},
		"DELETE /api/v1/food/saved/:id": {res: "saved", want: 404},
		"DELETE /api/v1/food/own/:id":   {res: "own", want: 404},

		"GET /api/v1/exercises/:id":                  {res: "exercise", want: 404},
		"GET /api/v1/exercises/:id/prs":              {res: "exercise", want: 404},
		"GET /api/v1/exercises/:id/history":          {res: "exercise", want: 404},
		"GET /api/v1/exercises/:id/summary":          {res: "exercise", want: 404},
		"GET /api/v1/exercises/:id/progress":         {res: "exercise", want: 404},
		"GET /api/v1/exercises/:id/workouts":         {res: "exercise", want: 404},
		"GET /api/v1/exercises/:id/usage":            {res: "exercise", want: 404},
		"GET /api/v1/exercises/:id/photo":            {res: "exercise", want: 404},
		"PUT /api/v1/exercises/:id":                  {res: "exercise", body: func(*tenantSeed, int64) any { return customExerciseBody("hijack") }, want: 404},
		"PUT /api/v1/exercises/:id/tracking-type":    {res: "exercise", body: func(*tenantSeed, int64) any { return map[string]any{"tracking_type": "time"} }, want: 404},
		"DELETE /api/v1/exercises/:id/tracking-type": {res: "exercise", want: 404},
		"POST /api/v1/exercises/:id/archive":         {res: "exercise", want: 404},
		"POST /api/v1/exercises/:id/unarchive":       {res: "exercise", want: 404},
		"POST /api/v1/exercises/:id/merge":           {res: "exercise", body: func(s *tenantSeed, _ int64) any { return map[string]any{"into_id": s.exerciseB} }, want: 404},
		"PUT /api/v1/exercises/:id/photo":            {res: "exercise", multipart: true, want: 404},
		"DELETE /api/v1/exercises/:id/photo":         {res: "exercise", want: 404},

		"GET /api/v1/programs/:id":                      {res: "program", want: 404},
		"PUT /api/v1/programs/:id":                      {res: "program", body: program, want: 404},
		"DELETE /api/v1/programs/:id":                   {res: "program", want: 404},
		"POST /api/v1/programs/:id/suggestions/resolve": {res: "program", body: func(s *tenantSeed, _ int64) any { return map[string]any{"accept": []int64{}, "dismiss": []int64{}} }, want: 404},

		"PATCH /api/v1/programs/:id":              {res: "program", body: func(*tenantSeed, int64) any { return map[string]any{"name": "hijack"} }, want: 404},
		"PUT /api/v1/programs/:id/day-order":      {res: "program", body: func(s *tenantSeed, _ int64) any { return map[string]any{"ids": []int64{s.day}} }, want: 404},
		"POST /api/v1/programs/:id/days":          {res: "program", body: func(*tenantSeed, int64) any { return map[string]any{"name": "hijack"} }, want: 404},
		"PATCH /api/v1/programs/:id/days/:dayId":  {res: "program", body: func(*tenantSeed, int64) any { return map[string]any{"name": "hijack"} }, want: 404},
		"DELETE /api/v1/programs/:id/days/:dayId": {res: "program", want: 404},
		"PUT /api/v1/programs/:id/days/:dayId/order": {res: "program", body: func(s *tenantSeed, _ int64) any {
			return map[string]any{"exercises": []any{map[string]any{"id": s.programRow}}}
		}, want: 404},
		"POST /api/v1/programs/:id/days/:dayId/exercises": {res: "program", body: func(_ *tenantSeed, c int64) any {
			return map[string]any{"exercises": []any{map[string]any{"exercise_id": c}}}
		}, want: 404},
		"PATCH /api/v1/programs/:id/days/:dayId/exercises/:exId":        {res: "program", body: func(*tenantSeed, int64) any { return map[string]any{"notes": "hijack"} }, want: 404},
		"DELETE /api/v1/programs/:id/days/:dayId/exercises/:exId":       {res: "program", want: 404},
		"POST /api/v1/programs/:id/days/:dayId/restore":                 {res: "program", want: 404},
		"POST /api/v1/programs/:id/days/:dayId/exercises/:exId/restore": {res: "program", want: 404},
	}
}

func allowlist() map[string]allowlisted {
	forCaller := "addresses no row by id: it returns or writes only the caller's own"
	return map[string]allowlisted{
		"GET /api/v1/me":                  {reason: forCaller},
		"GET /api/v1/settings":            {reason: forCaller},
		"GET /api/v1/kept":                {reason: forCaller},
		"PUT /api/v1/kept":                {reason: forCaller, body: func(int64) any { return map[string]any{"documents": []any{}} }},
		"PUT /api/v1/settings":            {reason: forCaller, body: func(int64) any { return map[string]any{"display_name": tenantBMarker + " renamed"} }},
		"PUT /api/v1/me/password":         {reason: "changes the caller's own login; no id", skip: true},
		"PUT /api/v1/me/email":            {reason: "changes the caller's own login; no id", skip: true},
		"DELETE /api/v1/me":               {reason: "deletes only the caller; run as the last step of the test", skip: true},
		"GET /api/v1/me/sign-in":          {reason: "how the caller can sign in; scanned for A's data"},
		"GET /api/v1/me/grant":            {reason: "what goes with the caller's session; no id"},
		"DELETE /api/v1/me/sessions":      {reason: "ends only the caller's own sessions; no id", skip: true},
		"GET /api/v1/workouts":            {reason: forCaller},
		"POST /api/v1/workouts":           {reason: forCaller, body: func(c int64) any { return workoutBody("B extra workout", c) }},
		"GET /api/v1/weight":              {reason: forCaller},
		"POST /api/v1/weight":             {reason: forCaller, body: func(int64) any { return map[string]any{"weight": 181, "notes": tenantBMarker + " extra"} }},
		"GET /api/v1/weight/stats":        {reason: forCaller},
		"GET /api/v1/stats/year":          {reason: forCaller},
		"GET /api/v1/stats/progress":      {reason: forCaller},
		"GET /api/v1/stats/bests":         {reason: forCaller},
		"GET /api/v1/workouts/summaries":  {reason: forCaller},
		"GET /api/v1/food":                {reason: forCaller},
		"POST /api/v1/food":               {reason: forCaller, body: func(int64) any { return foodBody("B extra food") }},
		"GET /api/v1/food/stats":          {reason: forCaller},
		"GET /api/v1/food/history":        {reason: forCaller},
		"GET /api/v1/food/saved":          {reason: forCaller},
		"GET /api/v1/food/usual":          {reason: forCaller},
		"POST /api/v1/food/saved":         {reason: forCaller, body: func(int64) any { return map[string]any{"name": "B extra favourite"} }},
		"GET /api/v1/food/search":         {reason: "proxies the public food database; no account data", skip: true},
		"GET /api/v1/food/barcode/:code":  {reason: "proxies the public food database; no account data", skip: true},
		"GET /api/v1/exercises/last-sets": {reason: forCaller},
		"GET /api/v1/exercises":           {reason: "catalog rows are shared by design; a user's custom rows are filtered to the caller"},
		"POST /api/v1/exercises":          {reason: forCaller, body: func(int64) any { return customExerciseBody("B extra exercise") }},
		"POST /api/v1/import/preview":     {reason: "stateless: reads the uploaded file and writes nothing", skip: true},
		"POST /api/v1/import":             {reason: "writes only into the caller's account from the uploaded file", skip: true},
		"POST /api/v1/restore": {reason: "writes only into the caller's account from the file it is sent", body: func(int64) any {
			return map[string]any{"schema_version": 1, "weight_logs": []any{map[string]any{"uid": "b-restore", "weight": 70,
				"logged_on": "2026-03-01", "logged_at": "2026-03-01T12:00:00Z"}}}
		}},
		"GET /api/v1/active-session":      {reason: "one snapshot per caller; no id"},
		"PUT /api/v1/active-session":      {reason: "one snapshot per caller; no id", body: func(int64) any { return map[string]any{"data": "B snapshot"} }},
		"DELETE /api/v1/active-session":   {reason: "one snapshot per caller; no id", body: func(int64) any { return nil }},
		"GET /api/v1/programs":            {reason: forCaller},
		"POST /api/v1/programs":           {reason: forCaller, body: func(c int64) any { return programBody(tenantBMarker+" extra program", c) }},
		"POST /api/v1/programs/starter":   {reason: "builds from catalog rows and the caller's own answers; a replayed client_id is looked up per user (programs_starter_test.go)", skip: true},
		"GET /api/v1/phone-photos":        {reason: forCaller},
		"GET /api/v1/phone-photos/:id":    {reason: "the id is looked up among the caller's own photos only; TestPhonePhotosKeepAccountsApart sends another account's", skip: true},
		"DELETE /api/v1/phone-photos/:id": {reason: "as GET", skip: true},
		"GET /api/v1/export":              {reason: "streams the caller's whole account; scanned for A's data"},
		"POST /api/v1/sync":               {reason: "addresses documents by uid inside the caller's own log; TestSyncKeepsAccountsApart sends another account's uid", body: func(int64) any { return map[string]any{} }},
	}
}

func numberedWorkout(name string, exercise int64, n tenantNumbers) map[string]any {
	w := workoutBody(name, exercise)
	w["duration"] = n.duration
	set := w["exercises"].([]any)[0].(map[string]any)["sets"].([]any)[0].(map[string]any)
	set["reps"], set["weight"] = n.reps, n.setWeight
	return w
}

func workoutBody(name string, catalog int64) map[string]any {
	return map[string]any{
		"name": name, "notes": name + " notes", "duration": 1800,
		"exercises": []any{map[string]any{"exercise_id": catalog, "notes": name + " ex", "sets": []any{
			map[string]any{"set_number": 1, "reps": 5, "weight": 100},
		}}},
	}
}

func programBody(name string, catalog int64) map[string]any {
	return map[string]any{
		"name": name, "notes": name + " notes",
		"days": []any{map[string]any{"name": name + " day", "exercises": []any{map[string]any{
			"exercise_id": catalog, "sets": []any{map[string]any{"set_number": 1, "target_reps": 5, "target_weight": 100}},
		}}}},
	}
}

func foodBody(name string) map[string]any {
	return map[string]any{"name": name, "meal": "lunch", "calories": 300, "servings": 1}
}

func customExerciseBody(name string) map[string]any {
	return map[string]any{"name": name, "muscle_group": "chest", "description": name + " description"}
}

func (a *api) callRaw(method, path, token, contentType string, body []byte) (int, []byte) {
	a.t.Helper()
	req := httptest.NewRequest(method, path, bytes.NewReader(body))
	req.Header.Set("Content-Type", contentType)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	a.r.ServeHTTP(w, req)
	return w.Code, w.Body.Bytes()
}

func (a *api) callJSON(method, path, token string, body any) (int, []byte) {
	a.t.Helper()
	var raw []byte
	if body != nil {
		var err error
		if raw, err = json.Marshal(body); err != nil {
			a.t.Fatal(err)
		}
	}
	return a.callRaw(method, path, token, "application/json", raw)
}

func tinyJPEG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 64, 64))
	for x := range 64 {
		for y := range 64 {
			img.Set(x, y, color.RGBA{R: uint8(x * 4), G: uint8(y * 4), B: 90, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, nil); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func (a *api) callPhoto(method, path, token string) (int, []byte) {
	a.t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	part, _ := mw.CreateFormFile("photo", "p.jpg")
	part.Write(tinyJPEG(a.t))
	mw.Close()
	return a.callRaw(method, path, token, mw.FormDataContentType(), buf.Bytes())
}

// create posts a body as the seed's owner and returns the new row's id, failing the test on
// anything but 201.
func (a *api) create(token, path string, body any) (int64, map[string]any) {
	a.t.Helper()
	code, raw := a.callJSON("POST", apiPrefix+path, token, body)
	if code != http.StatusCreated {
		a.t.Fatalf("seed POST %s = %d %s", path, code, raw)
	}
	var out struct {
		Data map[string]any `json:"data"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		a.t.Fatal(err)
	}
	return int64(out.Data["id"].(float64)), out.Data
}

func (a *api) mustOK(method, path, token string, body any) {
	a.t.Helper()
	if code, raw := a.callJSON(method, apiPrefix+path, token, body); code != http.StatusOK {
		a.t.Fatalf("seed %s %s = %d %s", method, path, code, raw)
	}
}

// seedTenant registers an account and gives it one of everything a route can address.
// tenantNumbers are the figures an account logs. A's are sentinels no other account holds, so
// an aggregate (a total, a stat, a chart) that leaks A's rows shows a number B never typed.
type tenantNumbers struct {
	weight, calories, setWeight float64
	reps, duration              int
}

var (
	sentinelNumbers = tenantNumbers{weight: 311.7, calories: 7313, setWeight: 413.1, reps: 3131, duration: 5431}
	ordinaryNumbers = tenantNumbers{weight: 175.5, calories: 300, setWeight: 100, reps: 5, duration: 1800}
)

// sentinelPattern matches a sentinel as a whole number in JSON, so a digit run inside a
// timestamp or a longer number does not count.
var sentinelPattern = regexp.MustCompile(`(^|[^0-9.])(311\.7|7313|413\.1|3131|5431)([^0-9]|$)`)

// randomID matches a uuid and a 32 digit hex id. Neither holds a figure anybody logged, but
// either can spell a sentinel, so both are blanked before the numbers are read.
var randomID = regexp.MustCompile(`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32}`)

// A photo id and a custom exercise's uuid are random hex, so now and then one spells a sentinel.
func TestLeaksReadsNoFigureInARandomID(t *testing.T) {
	for _, body := range []string{
		`{"photo_id":"5431ec2d9a0b4c6d8e1f2a3b4c5d6e7f"}`,
		`{"photo_id":"ab5431cd9a0b4c6d8e1f2a3b4c5d7313"}`,
		`{"custom_uuid":"9f0c2a1e-3131-4b7a-9c3d-5e6f7a8b9c0d"}`,
		`{"custom_uuid":"7313ab12-5431-4313-8a1b-0c1d2e3f5431"}`,
	} {
		if found := leaks([]byte(body)); len(found) > 0 {
			t.Errorf("leaks(%s) = %v, want nothing", body, found)
		}
	}
	// What A logs is still found, beside an id too.
	for body, n := range map[string]string{
		`{"weight":311.7}`: "311.7", `{"calories":7313}`: "7313", `{"sets":[{"weight":413.1}]}`: "413.1",
		`{"reps":3131}`: "3131", `{"change":-5431}`: "5431", `{"note":"5431s"}`: "5431", "a,7313,b": "7313",
		`{"photo_id":"5431ec2d9a0b4c6d8e1f2a3b4c5d6e7f","duration":5431}`: "5431",
	} {
		if found := leaks([]byte(body)); len(found) != 1 || found[0] != "number "+n {
			t.Errorf("leaks(%s) = %v, want number %s", body, found, n)
		}
	}
}

func (a *api) seedTenant(email, marker string, catalog int64, n tenantNumbers) *tenantSeed {
	a.t.Helper()
	token, _ := a.register(email)
	s := &tenantSeed{token: token, email: email, marker: marker, clientIDs: map[string]string{}}
	clientID := func(kind string, body map[string]any) map[string]any {
		id := fmt.Sprintf("%08x-0000-4000-8000-%012x", len(marker)*7919+len(kind), len(email)*104729+len(kind))
		body["client_id"] = id
		s.clientIDs[kind] = id
		return body
	}

	a.mustOK("PUT", "/settings", token, map[string]any{"display_name": marker + " name"})
	s.exercise, _ = a.create(token, "/exercises", clientID("exercise", customExerciseBody(marker+" custom")))
	s.exerciseB, _ = a.create(token, "/exercises", customExerciseBody(marker+" second"))
	if code, raw := a.callPhoto("PUT", fmt.Sprintf("%s/exercises/%d/photo", apiPrefix, s.exercise), token); code != http.StatusOK {
		a.t.Fatalf("seed photo = %d %s", code, raw)
	}
	a.mustOK("PUT", fmt.Sprintf("/exercises/%d/tracking-type", catalog), token, map[string]any{"tracking_type": map[bool]string{true: "reps", false: "time"}[marker == tenantAMarker]})

	var made map[string]any
	s.workout, made = a.create(token, "/workouts", clientID("workout", numberedWorkout(marker+" workout", s.exercise, n)))
	block := made["exercises"].([]any)[0].(map[string]any)
	s.workoutRow = int64(block["id"].(float64))
	s.set = int64(block["sets"].([]any)[0].(map[string]any)["id"].(float64))
	// a second workout through the catalog exercise so the history routes have rows too
	a.create(token, "/workouts", numberedWorkout(marker+" catalog workout", catalog, n))
	s.weight, _ = a.create(token, "/weight", clientID("weight", map[string]any{"weight": n.weight, "notes": marker + " weight"}))
	food := foodBody(marker + " food")
	food["calories"] = n.calories
	food["own"] = true
	s.food, _ = a.create(token, "/food", clientID("food", food))
	s.own = ownFoodID(a.t, marker+" food")
	s.saved, _ = a.create(token, "/food/saved", map[string]any{"name": marker + " favourite", "calories": n.calories})
	var prog map[string]any
	s.program, prog = a.create(token, "/programs", programBody(marker+" program", s.exercise))
	if days, _ := prog["days"].([]any); len(days) > 0 {
		day := days[0].(map[string]any)
		s.day = int64(day["id"].(float64))
		s.programRow = int64(day["exercises"].([]any)[0].(map[string]any)["id"].(float64))
		set := day["exercises"].([]any)[0].(map[string]any)["sets"].([]any)[0].(map[string]any)
		s.programSet = int64(set["id"].(float64))
	}
	if marker == tenantAMarker {
		// A beats its own target from the routine, which stages a suggestion: something real for
		// a foreign accept, dismiss or progress to wrongly act on.
		w := numberedWorkout(marker+" routine workout", s.exercise, n)
		w["program_id"], w["program_day_id"] = s.program, s.day
		w["exercises"].([]any)[0].(map[string]any)["sets"].([]any)[0].(map[string]any)["program_set_id"] = s.programSet
		a.create(token, "/workouts", w)
		if code, raw := a.callJSON("GET", fmt.Sprintf("%s/programs/%d", apiPrefix, s.program), token, nil); code != http.StatusOK || !strings.Contains(string(raw), "suggested_") {
			a.t.Fatalf("seed did not stage a suggestion on A's program: %d %s", code, raw)
		}
	}
	a.mustOK("PUT", "/active-session", token, map[string]any{"data": marker + " live session"})
	return s
}

func ownFoodID(t *testing.T, name string) (id int64) {
	t.Helper()
	if err := db.DB.QueryRow(`SELECT MAX(id) FROM own_foods WHERE name = ?`, name).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func (s *tenantSeed) id(res string) int64 {
	switch res {
	case "workout":
		return s.workout
	case "weight":
		return s.weight
	case "food":
		return s.food
	case "saved":
		return s.saved
	case "own":
		return s.own
	case "exercise":
		return s.exercise
	case "program":
		return s.program
	}
	panic("unknown resource " + res)
}

func substitute(pattern string, id int64) string {
	return strings.ReplaceAll(pattern, ":id", fmt.Sprint(id))
}

// snapshot reads everything A can read about its own account, as raw bytes, so two
// snapshots compare byte for byte.
func (a *api) snapshot(s *tenantSeed, catalog int64) map[string]string {
	a.t.Helper()
	paths := []string{
		"/me", "/settings", "/workouts", "/weight", "/weight/stats", "/food", "/food/stats", "/food/history",
		"/food/saved", "/food/usual", "/programs", "/active-session", "/exercises?mine=true",
		fmt.Sprintf("/exercises/%d", catalog),
		fmt.Sprintf("/workouts/%d", s.workout), fmt.Sprintf("/weight/%d", s.weight), fmt.Sprintf("/food/%d", s.food),
		fmt.Sprintf("/programs/%d", s.program),
		"/stats/bests", "/workouts/summaries", fmt.Sprintf("/workouts/%d/summary", s.workout), fmt.Sprintf("/programs/%d/rounds", s.program),
	}
	for _, sub := range []string{"", "/prs", "/history", "/summary", "/progress", "/workouts", "/usage", "/photo", "/photo?size=thumb"} {
		paths = append(paths, fmt.Sprintf("/exercises/%d%s", s.exercise, sub))
	}
	out := map[string]string{}
	for _, p := range paths {
		code, raw := a.callJSON("GET", apiPrefix+p, s.token, nil)
		out[p] = fmt.Sprintf("%d %s", code, raw)
	}
	return out
}

func diffSnapshots(before, after map[string]string) []string {
	var changed []string
	for p, b := range before {
		if after[p] != b {
			changed = append(changed, p)
		}
	}
	sort.Strings(changed)
	return changed
}

// leaks reports which of A's identifying strings appear in a response body.
func leaks(body []byte) []string {
	lower := strings.ToLower(string(body))
	var found []string
	for _, needle := range []string{tenantAMarker, tenantAEmail} {
		if strings.Contains(lower, strings.ToLower(needle)) {
			found = append(found, needle)
		}
	}
	for _, m := range sentinelPattern.FindAllStringSubmatch(randomID.ReplaceAllString(string(body), "id"), -1) {
		found = append(found, "number "+m[2])
	}
	return found
}

var volatileField = regexp.MustCompile(`"(id|user_id|exercise_id|created_at|updated_at|logged_at)":("[^"]*"|[0-9]+)`)

// stripVolatile blanks the fields that differ between two accounts seeded alike: ids and the
// moments rows were written.
func stripVolatile(raw []byte) string {
	return volatileField.ReplaceAllString(string(raw), `"$1":0`)
}

func routeKey(r gin.RouteInfo) string { return r.Method + " " + r.Path }

func TestNoRouteServesAnotherUsersRows(t *testing.T) {
	a := newAPI(t)
	// newAPI's router has no photo directory; build a second one over the same database.
	st := stores.New(db.DB)
	st.Photos.SetDir(filepath.Join(t.TempDir(), "exercise-photos"))
	gin.SetMode(gin.TestMode)
	a.r = gin.New()
	config.C.PhoneSync = true
	Setup(a.r, controllers.NewHandler(st))

	res, err := db.DB.Exec(`INSERT INTO exercises (name, muscle_group, category) VALUES ('Catalog Bench', 'chest', 'strength')`)
	if err != nil {
		t.Fatal(err)
	}
	catalog, _ := res.LastInsertId()

	// The first account on an instance is its admin; spend that on a third account so neither
	// tenant is one and the admin routes are exercised as an ordinary user.
	a.register("admin@example.com")
	A := a.seedTenant(tenantAEmail, tenantAMarker, catalog, sentinelNumbers)
	B := a.seedTenant(tenantBEmail, tenantBMarker, catalog, ordinaryNumbers)

	tenant, allowed := tenantRoutes(), allowlist()
	before := a.snapshot(A, catalog)
	if len(before) == 0 || !strings.Contains(before["/me"], tenantAEmail) || !strings.HasPrefix(before[fmt.Sprintf("/exercises/%d/photo", A.exercise)], "200 ") {
		t.Fatalf("A's seed is not readable, the test would prove nothing: %v", before["/me"])
	}

	// attack sends one request as B and checks what B was given and what A still has.
	attack := func(t *testing.T, name, method, path string, body any, multipart bool, wantStatus int, mustRefuse bool) (int, []byte) {
		t.Helper()
		var code int
		var raw []byte
		if multipart {
			code, raw = a.callPhoto(method, apiPrefix+path, B.token)
		} else {
			code, raw = a.callJSON(method, apiPrefix+path, B.token, body)
		}
		t.Logf("B %-7s %-48s -> %d", method, path, code)
		if found := leaks(raw); len(found) > 0 {
			t.Errorf("%s: B's response carries A's data %v: %d %s", name, found, code, raw)
		}
		if mustRefuse && code != wantStatus {
			t.Errorf("%s: B got %d, want %d: %s", name, code, wantStatus, raw)
		}
		if method != "GET" {
			if changed := diffSnapshots(before, a.snapshot(A, catalog)); len(changed) > 0 {
				t.Errorf("%s: B changed A's rows, these reads differ now: %v", name, changed)
			}
			before = a.snapshot(A, catalog)
		}
		return code, raw
	}

	t.Run("B's aggregates equal an identically seeded account's and hold none of A's numbers (before any write by B)", func(t *testing.T) {
		C := a.seedTenant("tenant-c@example.com", tenantBMarker, catalog, ordinaryNumbers)
		for _, p := range []string{"/weight/stats", "/food/stats", "/food/history", "/stats/year", "/stats/progress", "/stats/bests", "/workouts/summaries", "/weight", "/food", "/food/saved", "/food/usual"} {
			bCode, bRaw := a.callJSON("GET", apiPrefix+p, B.token, nil)
			cCode, cRaw := a.callJSON("GET", apiPrefix+p, C.token, nil)
			if found := leaks(bRaw); len(found) > 0 {
				t.Errorf("GET %s as B carries A's data %v: %s", p, found, bRaw)
			}
			if p[:5] != "/weig" && p != "/food" && p != "/food/saved" && p != "/food/usual" && p != "/workouts/summaries" && (bCode != cCode || stripVolatile(bRaw) != stripVolatile(cRaw)) {
				t.Errorf("GET %s differs between B and an identically seeded account:\nB: %d %s\nC: %d %s", p, bCode, bRaw, cCode, cRaw)
			}
		}
		for _, p := range []string{"/weight/stats", "/food/stats", "/food/history", "/stats/year"} {
			if code, raw := a.callJSON("GET", apiPrefix+p, A.token, nil); code != http.StatusOK || !sentinelPattern.Match(raw) {
				t.Logf("note: A's own %s holds no sentinel (%d), so only the comparison with C guards it", p, code)
			}
		}
	})

	covered := map[string]bool{}
	var unclassified []string
	counts := map[string]int{}

	for _, route := range a.r.Routes() {
		key := routeKey(route)
		covered[key] = true

		if _, ok := publicRoutes[key]; ok {
			counts["public"]++
			continue
		}
		if !strings.HasPrefix(route.Path, apiPrefix+"/") {
			unclassified = append(unclassified, key)
			continue
		}

		// Every protected route refuses a request with no token before anything else.
		if code, _ := a.callJSON(route.Method, strings.NewReplacer(":id", "1", ":code", "123456", ":dayId", "1", ":exId", "1", ":setId", "1").Replace(route.Path), "", nil); code != http.StatusUnauthorized {
			t.Errorf("%s with no token = %d, want 401", key, code)
		}

		switch {
		case strings.HasPrefix(route.Path, apiPrefix+"/admin/"):
			counts["admin"]++
			t.Run("admin "+key, func(t *testing.T) {
				code, raw := a.callJSON(route.Method, route.Path, B.token, nil)
				if code != http.StatusForbidden {
					t.Errorf("a non-admin got %d, want 403: %s", code, raw)
				}
			})
		case tenant[key].res != "":
			counts["substituted"]++
			tr := tenant[key]
			t.Run(key, func(t *testing.T) {
				var body any
				if tr.body != nil {
					body = tr.body(A, catalog)
				}
				row := A.programRow
				if tr.res == "workout" {
					row = A.workoutRow
				}
				path := strings.NewReplacer(":dayId", fmt.Sprint(A.day), ":exId", fmt.Sprint(row), ":setId", fmt.Sprint(A.set)).Replace(strings.TrimPrefix(route.Path, apiPrefix))
				attack(t, key, route.Method, substitute(path, A.id(tr.res)), body, tr.multipart, tr.want, true)
			})
		case allowed[key].reason != "":
			counts["allowlisted"]++
			al := allowed[key]
			if al.skip {
				continue
			}
			t.Run("allowlisted "+key, func(t *testing.T) {
				path := strings.TrimPrefix(route.Path, apiPrefix)
				if strings.Contains(path, ":") {
					t.Fatalf("%s is called with a path parameter still in it; classify it under tenantRoutes or mark it skip", key)
				}
				var body any
				if al.body != nil {
					body = al.body(catalog)
				}
				attack(t, key, route.Method, path, body, false, 0, false)
			})
		default:
			unclassified = append(unclassified, key)
		}
	}

	for _, key := range unclassified {
		t.Errorf("route %q is not classified in cross_tenant_test.go. Add it to tenantRoutes (it addresses a row by id: say which of A's ids fills the path and what body makes a valid request), to allowlist with a reason (it addresses no row by id), or to publicRoutes (it is deliberately outside the protected group).", key)
	}
	for key := range tenant {
		if !covered[key] {
			t.Errorf("tenantRoutes lists %q but the router has no such route: remove or rename it", key)
		}
	}
	for key := range allowed {
		if !covered[key] {
			t.Errorf("allowlist lists %q but the router has no such route: remove or rename it", key)
		}
	}
	t.Logf("routes covered: %v", counts)

	t.Run("attacks that need more than a path id", func(t *testing.T) {
		own := fmt.Sprintf("/exercises/%d", B.exercise)
		cases := []struct {
			name, method, path string
			body               any
			want               int  // 0: any answer, as long as A's data stays put
			refuse             bool // the request names A's custom exercise, so it must not succeed
		}{
			{"merge B's exercise into A's", "POST", own + "/merge", map[string]any{"into_id": A.exercise}, 400, true},
			{"a workout using A's custom exercise", "POST", "/workouts", workoutBody("steal", A.exercise), 0, true},
			{"a program using A's custom exercise", "POST", "/programs", programBody("steal", A.exercise), 0, true},
			{"B's workout edited to use A's exercise", "PUT", fmt.Sprintf("/workouts/%d", B.workout), workoutBody("steal", A.exercise), 0, true},
			{"a workout stamped onto A's program", "POST", "/workouts", func() any {
				w := workoutBody("progress A", catalog)
				w["program_id"], w["program_day_id"] = A.program, A.day
				return w
			}(), 0, false},
			{"a workout beating A's routine targets through A's program set", "POST", "/workouts", func() any {
				w := numberedWorkout("progress A harder", catalog, tenantNumbers{reps: 90, setWeight: 900, duration: 60})
				w["program_id"], w["program_day_id"] = A.program, A.day
				w["exercises"].([]any)[0].(map[string]any)["sets"].([]any)[0].(map[string]any)["program_set_id"] = A.programSet
				return w
			}(), 0, false},
			{"accept A's staged suggestion from B's own program", "POST", fmt.Sprintf("/programs/%d/suggestions/resolve", B.program), map[string]any{"accept": []int64{A.programSet}, "dismiss": []int64{}}, 0, false},
			{"dismiss A's staged suggestion from B's own program", "POST", fmt.Sprintf("/programs/%d/suggestions/resolve", B.program), map[string]any{"accept": []int64{}, "dismiss": []int64{A.programSet}}, 0, false},
			{"B's program edited to carry A's day id", "PUT", fmt.Sprintf("/programs/%d", B.program), func() any {
				p := programBody(tenantBMarker+" takeover", catalog)
				p["day_ids_known"] = true
				p["days"].([]any)[0].(map[string]any)["id"] = A.day
				return p
			}(), 0, false},
			{"a set added to A's exercise through B's own workout", "POST", fmt.Sprintf("/workouts/%d/exercises/%d/sets", B.workout, A.workoutRow), map[string]any{"reps": 9}, 404, false},
			{"usage of A's exercise as a merge target", "GET", own + fmt.Sprintf("/usage?into=%d", A.exercise), nil, 0, false},
		}
		for _, c := range cases {
			t.Run(c.name, func(t *testing.T) {
				code, raw := attack(t, c.name, c.method, c.path, c.body, false, c.want, c.want != 0)
				if c.refuse && code < 400 {
					t.Errorf("accepted a request that names A's custom exercise: %d %s", code, raw)
				}
			})
		}
	})

	t.Run("a row of A's named under B's own program and day", func(t *testing.T) {
		// The attacks above replace B's days, so B gets a program nothing has touched: without a day
		// and a row of B's own, these would be refused before the check they are here to prove.
		id, made := a.create(B.token, "/programs", programBody(tenantBMarker+" rows", catalog))
		day := made["days"].([]any)[0].(map[string]any)
		bDay := int64(day["id"].(float64))
		bRow := int64(day["exercises"].([]any)[0].(map[string]any)["id"].(float64))
		a.mustOK("PATCH", fmt.Sprintf("/programs/%d/days/%d/exercises/%d", id, bDay, bRow), B.token, map[string]any{"notes": "mine"})
		underOwnDay := fmt.Sprintf("/programs/%d/days/%d/exercises", id, bDay)
		aRow := fmt.Sprintf("%s/%d", underOwnDay, A.programRow)
		aDay := fmt.Sprintf("/programs/%d/days/%d", id, A.day)
		for _, c := range []struct {
			name, method, path string
			body               any
			want               int
		}{
			{"A's day renamed", "PATCH", aDay, map[string]any{"name": "hijack"}, 404},
			{"A's day removed", "DELETE", aDay, nil, 200},
			{"A's day restored", "POST", aDay + "/restore", nil, 404},
			{"A's day copied", "POST", fmt.Sprintf("/programs/%d/days", id), map[string]any{"copy_of": A.day}, 404},
			{"A's row edited", "PATCH", aRow, map[string]any{"notes": "hijack"}, 404},
			{"A's row removed", "DELETE", aRow, nil, 200},
			{"A's row restored", "POST", aRow + "/restore", nil, 404},
			{"A's custom exercise added", "POST", underOwnDay, map[string]any{"exercises": []any{map[string]any{"exercise_id": A.exercise}}}, 400},
			{"B's row swapped to A's custom exercise", "PATCH", fmt.Sprintf("%s/%d", underOwnDay, bRow), map[string]any{"exercise_id": A.exercise, "sets": []any{}}, 400},
		} {
			t.Run(c.name, func(t *testing.T) { attack(t, c.name, c.method, c.path, c.body, false, c.want, true) })
		}
	})

	t.Run("a replayed client_id never returns or touches A's row", func(t *testing.T) {
		replays := []struct {
			kind, path string
			body       map[string]any
			aID        int64
		}{
			{"workout", "/workouts", workoutBody("replay workout", catalog), A.workout},
			{"food", "/food", foodBody("replay food"), A.food},
			{"weight", "/weight", map[string]any{"weight": 190, "notes": tenantBMarker + " replay weight"}, A.weight},
			{"exercise", "/exercises", customExerciseBody("replay exercise"), A.exercise},
		}
		for _, r := range replays {
			r.body["client_id"] = A.clientIDs[r.kind]
			code, raw := attack(t, "replay "+r.kind, "POST", r.path, r.body, false, 0, false)
			var out struct {
				Data struct {
					ID int64 `json:"id"`
				} `json:"data"`
			}
			_ = json.Unmarshal(raw, &out)
			if code != http.StatusCreated && code != http.StatusOK {
				t.Errorf("replay %s = %d %s, want B's own new row", r.kind, code, raw)
			}
			if out.Data.ID == r.aID || !strings.Contains(string(raw), "replay") {
				t.Errorf("replay %s answered A's row or not B's new one: %s", r.kind, raw)
			}
		}
	})

	t.Run("a merge refusal gives no hint whether the target exists", func(t *testing.T) {
		merge := func(into int64) (int, string) {
			code, raw := a.callJSON("POST", fmt.Sprintf("%s/exercises/%d/merge", apiPrefix, B.exercise), B.token, map[string]any{"into_id": into})
			return code, string(raw)
		}
		foreignCode, foreign := merge(A.exercise)
		missingCode, missing := merge(999999)
		if foreignCode != missingCode || foreign != missing {
			t.Errorf("merging into A's exercise answers %d %s but into a missing one %d %s", foreignCode, foreign, missingCode, missing)
		}
		if !strings.Contains(foreign, `"code":"INVALID_MERGE_TARGET"`) {
			t.Errorf("merge refusal = %d %s, want INVALID_MERGE_TARGET", foreignCode, foreign)
		}
	})

	t.Run("A's workout on a shared catalog exercise does not reach B's reads of it", func(t *testing.T) {
		scanned := 0
		for _, sub := range []string{"prs", "history", "summary", "progress", "workouts", "usage"} {
			path := fmt.Sprintf("/exercises/%d/%s", catalog, sub)
			aCode, aRaw := a.callJSON("GET", apiPrefix+path, A.token, nil)
			if aCode == http.StatusOK && sentinelPattern.Match(aRaw) {
				scanned++
			}
			code, raw := a.callJSON("GET", apiPrefix+path, B.token, nil)
			if code != http.StatusOK {
				t.Errorf("GET %s as B = %d %s", path, code, raw)
			}
			if found := leaks(raw); len(found) > 0 {
				t.Errorf("GET %s as B carries A's data %v: %s", path, found, raw)
			}
		}
		if scanned == 0 {
			t.Error("none of the catalog exercise reads shows A its own sentinel numbers, so the scan above proves nothing")
		}
	})

	t.Run("tracking-type overrides are per user", func(t *testing.T) {
		path := fmt.Sprintf("%s/exercises/%d", apiPrefix, catalog)
		typeOf := func(token string) string {
			code, raw := a.callJSON("GET", path, token, nil)
			var out struct {
				Data struct {
					TrackingType string `json:"tracking_type"`
				} `json:"data"`
			}
			_ = json.Unmarshal(raw, &out)
			if code != http.StatusOK {
				t.Fatalf("GET catalog exercise = %d %s", code, raw)
			}
			return out.Data.TrackingType
		}
		if a, b := typeOf(A.token), typeOf(B.token); a != "reps" || b != "time" {
			t.Fatalf("A reads %q, B reads %q on one catalog exercise, want reps and time", a, b)
		}
		if code, raw := a.callJSON("DELETE", path+"/tracking-type", B.token, nil); code != http.StatusOK {
			t.Fatalf("B clearing its own override = %d %s", code, raw)
		}
		if got := typeOf(A.token); got != "reps" {
			t.Errorf("B clearing its override changed A's to %q", got)
		}
	})

	t.Run("an export as B holds none of A's rows", func(t *testing.T) {
		for _, format := range []string{"json", "csv"} {
			code, raw := a.callJSON("GET", apiPrefix+"/export?format="+format, B.token, nil)
			if code != http.StatusOK {
				t.Fatalf("export %s = %d", format, code)
			}
			if found := leaks(raw); len(found) > 0 {
				t.Errorf("export %s as B carries A's data %v", format, found)
			}
			if !strings.Contains(string(raw), tenantBMarker) && format == "json" {
				t.Errorf("export json as B has none of B's own rows; the scan proves nothing")
			}
		}
	})

	t.Run("B's lists hold B's rows and not A's", func(t *testing.T) {
		for _, p := range []string{"/workouts", "/weight", "/food", "/food/saved", "/food/usual", "/programs", "/exercises?mine=true", "/me", "/settings"} {
			code, raw := a.callJSON("GET", apiPrefix+p, B.token, nil)
			if code != http.StatusOK {
				t.Errorf("GET %s = %d %s", p, code, raw)
			}
			if found := leaks(raw); len(found) > 0 {
				t.Errorf("GET %s as B carries A's data %v: %s", p, found, raw)
			}
			if !strings.Contains(string(raw), tenantBMarker) && !strings.Contains(string(raw), tenantBEmail) {
				t.Errorf("GET %s as B has none of B's rows; the scan proves nothing: %s", p, raw)
			}
		}
	})

	t.Run("deleting B's account leaves A whole", func(t *testing.T) {
		code, raw := a.callJSON("DELETE", apiPrefix+"/me", B.token, map[string]string{"current_password": "password123"})
		if code != http.StatusOK {
			t.Fatalf("DELETE /me as B = %d %s", code, raw)
		}
		if changed := diffSnapshots(before, a.snapshot(A, catalog)); len(changed) > 0 {
			t.Errorf("deleting B changed A's rows: %v", changed)
		}
	})
}
