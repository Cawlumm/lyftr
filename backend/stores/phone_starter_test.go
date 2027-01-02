package stores

// The starter plan's shared cases; the Jest half is packages/shared/src/phone/starterPlan.test.ts.
// A case is a catalog, thinned or changed in each variant, and the answers to plan for.
//
//	go test ./stores -run TestSharedCases_starterPlan -write-cases  # answers again
//	go test ./stores -run PhoneStarterGenerate -gen-cases           # inputs and answers again
//	PHONE_BIG_GRID=/tmp/big.json go test ./stores -run PhoneStarterGenerate -gen-cases
//
// The last writes every answer with eight sets of gear and many more thinned catalogs to that file
// and nothing else; Jest run with the same variable compares them.

import (
	"encoding/json"
	"errors"
	"fmt"
	"math/rand"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
)

type starterVariant struct {
	// Alone: the rows are the whole catalog, not a change to the case's.
	Alone   bool     `json:"alone,omitempty"`
	Remove  string   `json:"remove,omitempty"` // ids, comma between
	Rows    []string `json:"rows,omitempty"`   // "id|slug|name|equipment|tracking|own or hidden"
	Queries []string `json:"queries"`          // "goal|experience|days|equipment,...|locale|id:tracking,..."
}

type starterInput struct {
	Rows     []string         `json:"rows"`
	Variants []starterVariant `json:"variants"`
}

func starterRow(id int, slug, name, equipment, tracking, flag string) string {
	return fmt.Sprintf("%d|%s|%s|%s|%s|%s", id, slug, name, equipment, tracking, flag)
}

func starterQuery(a StarterAnswers, locale, override string) string {
	return strings.Join([]string{a.Goal, a.Experience, strconv.Itoa(a.DaysPerWeek), strings.Join(a.Equipment, ","), locale, override}, "|")
}

func variantRows(base []string, v starterVariant) []string {
	if v.Alone {
		return v.Rows
	}
	id := func(row string) int {
		n, _ := strconv.Atoi(row[:strings.IndexByte(row, '|')])
		return n
	}
	changed := map[int]bool{}
	for _, r := range v.Rows {
		changed[id(r)] = true
	}
	out := slices.DeleteFunc(slices.Clone(base), func(r string) bool {
		return changed[id(r)] || slices.Contains(strings.Split(v.Remove, ","), strconv.Itoa(id(r)))
	})
	return append(out, v.Rows...)
}

// starterAnswer is each query's plan as one line, "name#day:id setsxtarget rRest,..#..", or "".
func starterAnswer(t *testing.T, in starterInput) []string {
	out := []string{}
	for _, v := range in.Variants {
		conn := testDB(t)
		uid := newUser(t, conn, "cases@example.com")
		tx, err := conn.Begin()
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range variantRows(in.Rows, v) {
			f := strings.Split(row, "|")
			var owner, missing any
			switch f[5] {
			case "own":
				owner = uid
			case "hidden":
				missing = "2026-01-01"
			}
			if _, err := tx.Exec(`INSERT INTO exercises (id, slug, name, equipment, tracking_type, owner_user_id, upstream_missing_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
				f[0], f[1], f[2], f[3], f[4], owner, missing); err != nil {
				t.Fatal(err)
			}
		}
		if err := tx.Commit(); err != nil {
			t.Fatal(err)
		}
		ps := NewProgramStore(conn)
		found := map[string]*starterMatch{}
		for _, q := range v.Queries {
			out = append(out, starterPlanLine(t, ps, uid, q, found))
		}
		conn.Close()
	}
	return out
}

// starterPlanLine is CreateStarter without the save, which TestCreateStarterOnTheFullCatalog covers
// and which would take most of the time here.
func starterPlanLine(t *testing.T, ps *ProgramStore, uid int64, query string, found map[string]*starterMatch) string {
	f := strings.Split(query, "|")
	days, _ := strconv.Atoi(f[2])
	a := StarterAnswers{Goal: f[0], Experience: f[1], DaysPerWeek: days}
	if f[3] != "" {
		a.Equipment = strings.Split(f[3], ",")
	}
	if f[5] != "" {
		if _, err := ps.db.Exec(`DELETE FROM exercise_tracking_overrides`); err != nil {
			t.Fatal(err)
		}
		for _, o := range strings.Split(f[5], ",") {
			id, tracking, _ := strings.Cut(o, ":")
			if _, err := ps.db.Exec(`INSERT INTO exercise_tracking_overrides (user_id, exercise_id, tracking_type) VALUES (?, ?, ?)`, uid, id, tracking); err != nil {
				t.Fatal(err)
			}
		}
		found = map[string]*starterMatch{} // one person's types, not the next query's
		defer func() {
			if _, err := ps.db.Exec(`DELETE FROM exercise_tracking_overrides`); err != nil {
				t.Fatal(err)
			}
		}()
	}
	req, err := BuildStarter(a, func(p starterPick) (starterMatch, bool) {
		m, seen := found[p.Slug]
		if !seen {
			var err error
			if m, err = ps.catalogMatch(uid, p); err != nil {
				t.Fatal(err)
			}
			found[p.Slug] = m
		}
		if m == nil {
			return starterMatch{}, false
		}
		return *m, true
	})
	if errors.Is(err, ErrStarterUnavailable) {
		return ""
	}
	if err != nil {
		t.Fatal(err)
	}
	nameStarter(&req, f[4])
	line := req.Name + req.Notes
	for _, d := range req.Days {
		exercises := make([]string, len(d.Exercises))
		for i, ex := range d.Exercises {
			first := ex.Sets[0]
			for j, s := range ex.Sets {
				if s.SetNumber != j+1 || s.TargetReps != first.TargetReps || s.TargetDuration != first.TargetDuration || s.TargetWeight != 0 || s.TargetDistance != 0 {
					t.Fatalf("sets that one line cannot say: %+v", ex.Sets)
				}
			}
			target := strconv.Itoa(first.TargetReps)
			if first.TargetDuration != 0 {
				target = fmt.Sprintf("%d+%ds", first.TargetReps, first.TargetDuration)
			}
			exercises[i] = fmt.Sprintf("%d %dx%s r%d", ex.ExerciseID, len(ex.Sets), target, ex.RestSeconds)
		}
		line += "#" + d.Name + ":" + strings.Join(exercises, ",")
	}
	return line
}

func TestSharedCases_starterPlan(t *testing.T) {
	runSharedCases(t, "starterPlan", starterAnswer)
}

func TestPhoneStarterGenerate(t *testing.T) {
	if !*GenCases {
		t.Skip("run with -gen-cases")
	}
	big := os.Getenv("PHONE_BIG_GRID")
	stride, thinned := 7, 24
	if big != "" {
		stride, thinned = 1, 250
	}
	rows := func(catalog []catalogRow) []string {
		out := make([]string, len(catalog))
		for i, r := range catalog {
			out[i] = starterRow(i+1, r.Slug, r.Name, r.Equipment, DefaultTrackingType(r.Category, r.Slug), "")
		}
		return out
	}
	full, stub := readFullCatalog(t), readSmallCatalog(t)
	// Only the rows the builder can choose, under the ids they have in the whole catalog.
	picked := map[string]bool{}
	for _, s := range starterSlots {
		for _, g := range append(slices.Clone(s.Trained), s.Novice...) {
			for _, p := range g {
				picked[p.Slug] = true
			}
		}
	}
	var base []string
	var pickable []int // places in the whole catalog
	for i, r := range rows(full) {
		if picked[full[i].Slug] {
			base = append(base, r)
			pickable = append(pickable, i)
		}
	}
	rng := rand.New(rand.NewSource(1))
	equipment := append(slices.Clone(commonEquipment()[:7]), []string{"bands", "exercise-ball", "medicine-ball"})
	anyAnswers := func(locale, override string) string {
		var kit []string
		for _, e := range CustomEquipment {
			if rng.Intn(3) == 0 {
				kit = append(kit, e)
			}
		}
		return starterQuery(StarterAnswers{Goal: starterGoals[rng.Intn(5)], Experience: starterLevels[rng.Intn(4)],
			DaysPerWeek: 2 + rng.Intn(5), Equipment: kit}, locale, override)
	}

	// Every goal, level and day count with eight sets of gear is 800 plans; the file holds one in seven.
	var grid []string
	n := 0
	eachAnswer(equipment, func(a StarterAnswers, _ string) {
		if n%stride == 0 {
			grid = append(grid, starterQuery(a, "en", ""))
		}
		n++
	})
	for _, locale := range []string{"es", "es-MX", "es-419", "ES", "pt", "en-GB", "", "es", "es"} {
		grid = append(grid, anyAnswers(locale, ""))
	}
	for _, days := range []int{-1, 0, 1, 7, 30} {
		grid = append(grid, starterQuery(StarterAnswers{Goal: "build_muscle", Experience: "new", DaysPerWeek: days, Equipment: fullGym}, "en", ""))
	}
	for _, odd := range []string{"constructor", "toString", "NEW", "expert"} {
		grid = append(grid, starterQuery(StarterAnswers{Goal: odd, Experience: odd, DaysPerWeek: 4, Equipment: []string{odd, "barbell", "barbell"}}, "en", ""))
	}
	in := starterInput{Rows: base, Variants: []starterVariant{{Queries: grid}}}

	others := starterVariant{Alone: true, Rows: rows(stub)}
	for range 20 {
		others.Queries = append(others.Queries, anyAnswers("en", ""))
	}
	in.Variants = append(in.Variants, others, starterVariant{Alone: true, Queries: []string{anyAnswers("en", "")}})

	// Thinned: rows missing, renamed (found by name), hidden, or shadowed by a person's own.
	for range thinned {
		var v starterVariant
		gone, renamed, odd := rng.Intn(95), rng.Intn(50), rng.Intn(25)
		for k, at := range pickable {
			f := strings.Split(base[k], "|")
			id, slug, name := at+1, f[1], f[2]
			if rng.Intn(100) < gone {
				v.Remove = strings.TrimPrefix(v.Remove+","+strconv.Itoa(id), ",")
				continue
			}
			changed := false
			if rng.Intn(100) < renamed {
				slug += "-old"
				if rng.Intn(4) == 0 {
					name = strings.ToUpper(name)
				}
				changed = true
			}
			flag, twin := "", ""
			if rng.Intn(100) < odd {
				// Names are unique in the table as written, not once lowercased.
				lower := strings.ToLower(name)
				switch rng.Intn(3) {
				case 0: // the person's own under the catalog's name
					twin = starterRow(id+10000, "own-"+slug, lower, f[3], f[4], "own")
				case 1: // a second row of the same name
					twin = starterRow(id+10000, "twin-"+slug, lower, f[3], f[4], "")
				default: // the row left the catalog, and another of the name stayed
					flag, changed = "hidden", true
					twin = starterRow(id+10000, "new-"+slug, lower, f[3], f[4], "")
				}
				if lower == name {
					twin = strings.Replace(twin, "|"+lower+"|", "|"+strings.ToUpper(lower)+"|", 1)
				}
			}
			if changed {
				v.Rows = append(v.Rows, starterRow(id, slug, name, f[3], f[4], flag))
			}
			if twin != "" {
				v.Rows = append(v.Rows, twin)
			}
		}
		v.Queries = []string{anyAnswers("en", ""), anyAnswers("en", "")}
		in.Variants = append(in.Variants, v)
	}
	// A person's own exercises are never the plan's, even where the catalog has nothing else.
	mine := starterVariant{Alone: true, Queries: []string{starterQuery(StarterAnswers{Goal: "build_muscle", Experience: "some", DaysPerWeek: 3, Equipment: fullGym}, "en", "")}}
	for _, row := range base {
		mine.Rows = append(mine.Rows, row+"own")
	}
	in.Variants = append(in.Variants, mine)
	// A person's own tracking types.
	var own starterVariant
	for range 24 {
		var override []string
		for _, at := range pickable {
			if rng.Intn(3) == 0 {
				override = append(override, fmt.Sprintf("%d:%s", at+1, TrackingTypes[rng.Intn(len(TrackingTypes))]))
			}
		}
		own.Queries = append(own.Queries, anyAnswers("en", strings.Join(override, ",")))
	}
	in.Variants = append(in.Variants, own)

	cases := []NamedCase{{Name: "the whole catalog, thinned and changed", Input: in, Answer: starterAnswer(t, in)}}
	if big == "" {
		WriteCaseFile(t, "starterPlan", cases)
		return
	}
	out, err := json.Marshal(map[string]any{"rule": "starterPlan", "cases": cases})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(big, out, 0o644); err != nil {
		t.Fatal(err)
	}
}
