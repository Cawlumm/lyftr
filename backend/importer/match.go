package importer

import (
	"sort"
	"strings"
	"unicode"
)

// Candidate is an exercise the user can log: a visible catalog row or one of their own
// non-archived customs. A row merged into another is passed as its target by the store.
type Candidate struct {
	ID        int64
	Name      string
	Slug      string
	Equipment string
	Custom    bool
}

type Match struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
	// How is "custom" (the user's own exercise of that name), "alias", "exact" or "normalised".
	How string `json:"how"`
}

type Suggestion struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// Guess is what a new custom exercise for an unmatched name would be prefilled with. The
// muscle is empty when nothing in the name says; the person then picks one.
type Guess struct {
	MuscleGroup string `json:"muscle_group"`
	Category    string `json:"category"`
	Equipment   string `json:"equipment"`
}

// normKey lowercases and turns every run of non-letters and non-digits into one space, so
// "Bench Press (Barbell)", "bench-press  barbell" and "Bench press, Barbell" are one key.
func normKey(s string) string {
	var b strings.Builder
	space := true
	for _, r := range strings.ToLower(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
			space = false
		} else if !space {
			b.WriteByte(' ')
			space = true
		}
	}
	return strings.TrimSpace(b.String())
}

// equipmentWords maps the bracketed equipment suffix of a name ("Bench Press (Barbell)") to the catalog's equipment slug
// and the words the catalog puts in front of a name.
var equipmentWords = map[string]struct{ slug, word string }{
	"barbell":         {"barbell", "barbell"},
	"dumbbell":        {"dumbbell", "dumbbell"},
	"dumbbells":       {"dumbbell", "dumbbell"},
	"machine":         {"machine", "machine"},
	"cable":           {"cable", "cable"},
	"smith machine":   {"machine", "smith machine"},
	"kettlebell":      {"kettlebells", "kettlebell"},
	"band":            {"bands", "band"},
	"resistance band": {"bands", "band"},
	"ez bar":          {"e-z-curl-bar", "ez bar"},
	"ez curl bar":     {"e-z-curl-bar", "ez bar"},
	"body weight":     {"body-only", ""},
	"bodyweight":      {"body-only", ""},
	"none":            {"body-only", ""},
	"plate":           {"other", ""},
	"trap bar":        {"barbell", "trap bar"},
}

// splitEquipment separates a trailing "(Barbell)" from the name.
func splitEquipment(name string) (base, hint string) {
	name = strings.TrimSpace(name)
	if !strings.HasSuffix(name, ")") {
		return name, ""
	}
	i := strings.LastIndex(name, "(")
	if i < 0 {
		return name, ""
	}
	return strings.TrimSpace(name[:i]), normKey(name[i+1 : len(name)-1])
}

// Matcher resolves source names against the exercises one user can log.
type Matcher struct {
	byKey   map[string][]Candidate
	bySlug  map[string]Candidate
	customs map[string]Candidate
	all     []Candidate
	tokens  [][]string
}

func NewMatcher(cands []Candidate) *Matcher {
	m := &Matcher{byKey: map[string][]Candidate{}, bySlug: map[string]Candidate{}, customs: map[string]Candidate{}}
	for _, c := range cands {
		k := normKey(c.Name)
		m.byKey[k] = append(m.byKey[k], c)
		if c.Slug != "" {
			m.bySlug[c.Slug] = c
		}
		if c.Custom {
			m.customs[k] = c
		}
		m.all = append(m.all, c)
		m.tokens = append(m.tokens, strings.Fields(k))
	}
	return m
}

var aliasBySource = func() map[string]string {
	out := make(map[string]string, len(aliases))
	for _, a := range aliases {
		out[normKey(a.Name)] = a.Slug
	}
	return out
}()

func first(cs []Candidate, wantCustom bool) (Candidate, bool) {
	for _, c := range cs {
		if c.Custom == wantCustom {
			return c, true
		}
	}
	return Candidate{}, false
}

// Find returns the exercise a source name means, or false. Order: the user's own exercise
// of that name (so one made by an earlier import is reused), the curated alias table, then
// the name read as "<equipment> <name>" and "<name>, <equipment>" against the catalog.
func (m *Matcher) Find(source string) (Match, bool) {
	key := normKey(source)
	if key == "" {
		return Match{}, false
	}
	if c, ok := m.customs[key]; ok {
		return Match{c.ID, c.Name, "custom"}, true
	}
	if slug, ok := aliasBySource[key]; ok {
		if c, ok := m.bySlug[slug]; ok {
			if normKey(c.Name) == key {
				return Match{c.ID, c.Name, "exact"}, true
			}
			return Match{c.ID, c.Name, "alias"}, true
		}
	}
	if c, ok := first(m.byKey[key], false); ok {
		return Match{c.ID, c.Name, "exact"}, true
	}
	base, hint := splitEquipment(source)
	if hint == "" {
		return Match{}, false
	}
	baseKey := normKey(base)
	words := []string{hint}
	if e, ok := equipmentWords[hint]; ok && e.word != "" && e.word != hint {
		words = append(words, e.word)
	}
	for _, w := range words {
		for _, k := range []string{w + " " + baseKey, baseKey + " " + w} {
			if c, ok := first(m.byKey[k], false); ok {
				return Match{c.ID, c.Name, "normalised"}, true
			}
		}
	}
	if e, ok := equipmentWords[hint]; ok && e.word == "" {
		if c, ok := first(m.byKey[baseKey], false); ok {
			return Match{c.ID, c.Name, "normalised"}, true
		}
	}
	return Match{}, false
}

// Suggest returns up to three catalog or custom exercises sharing the most words with the name.
func (m *Matcher) Suggest(source string) []Suggestion {
	base, hint := splitEquipment(source)
	want := strings.Fields(normKey(base))
	if len(want) == 0 {
		return []Suggestion{}
	}
	wantSet := map[string]bool{}
	for _, w := range want {
		wantSet[w] = true
	}
	type scored struct {
		i     int
		score float64
	}
	var hits []scored
	for i, toks := range m.tokens {
		common := 0
		for _, t := range toks {
			if wantSet[t] {
				common++
			}
		}
		if common == 0 {
			continue
		}
		score := float64(common) / float64(len(toks)+len(want)-common)
		if e, ok := equipmentWords[hint]; ok && m.all[i].Equipment == e.slug {
			score += 0.15
		}
		if score >= 0.3 {
			hits = append(hits, scored{i, score})
		}
	}
	sort.SliceStable(hits, func(a, b int) bool {
		if hits[a].score != hits[b].score {
			return hits[a].score > hits[b].score
		}
		return m.all[hits[a].i].Name < m.all[hits[b].i].Name
	})
	out := []Suggestion{}
	for _, h := range hits {
		if len(out) == 3 {
			break
		}
		out = append(out, Suggestion{m.all[h.i].ID, m.all[h.i].Name})
	}
	return out
}

var muscleHints = []struct {
	muscle string
	words  []string
}{
	{"chest", []string{"bench press", "chest", "pec", "push up", "pushup", "fly", "flye", "crossover"}},
	{"lats", []string{"pulldown", "pull up", "pullup", "chin up", "chinup", "lat "}},
	{"middle-back", []string{"row"}},
	{"quadriceps", []string{"squat", "leg press", "leg extension", "lunge", "step up", "hack"}},
	{"hamstrings", []string{"deadlift", "leg curl", "hamstring", "good morning"}},
	{"glutes", []string{"hip thrust", "glute", "bridge", "kickback"}},
	{"calves", []string{"calf"}},
	{"biceps", []string{"curl"}},
	{"triceps", []string{"tricep", "pushdown", "skull", "dip", "extension"}},
	{"shoulders", []string{"shoulder", "overhead press", "lateral raise", "front raise", "rear delt", "face pull", "arnold", "military"}},
	{"traps", []string{"shrug", "upright row"}},
	{"abdominals", []string{"crunch", "plank", "sit up", "situp", "leg raise", "ab ", "twist", "dead bug"}},
	{"lower-back", []string{"back extension", "hyperextension"}},
	{"forearms", []string{"wrist", "grip", "farmer"}},
}

var cardioWords = []string{"run", "jog", "treadmill", "cycl", "bike", "row machine", "rowing", "elliptical", "walk", "swim", "stair", "jump rope", "skipping", "ski"}

// GuessNew proposes taxonomy values for a custom exercise made from a source name.
func GuessNew(source string) Guess {
	base, hint := splitEquipment(source)
	key := " " + normKey(base) + " "
	g := Guess{Category: "strength", Equipment: "body-only"}
	if e, ok := equipmentWords[hint]; ok {
		g.Equipment = e.slug
	}
	for _, w := range cardioWords {
		if strings.Contains(key, " "+w) {
			g.Category, g.MuscleGroup = "cardio", "quadriceps"
			if hint == "" {
				g.Equipment = "other"
			}
			return g
		}
	}
	for _, mh := range muscleHints {
		for _, w := range mh.words {
			if strings.Contains(key, " "+w) {
				g.MuscleGroup = mh.muscle
				return g
			}
		}
	}
	return g
}
