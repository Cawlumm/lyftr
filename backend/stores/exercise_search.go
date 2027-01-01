package stores

import (
	"sort"
	"strings"

	"github.com/Cawlumm/lyftr-backend/models"
)

// everydayNames maps the words people use for a lift to names in the catalogue. It must stay in
// line with EVERYDAY in packages/shared/src/phone/exercises.ts; the shared exerciseSearch cases
// run both sides on the same searches.
var everydayNames = map[string][]string{
	"overhead press": {"shoulder press", "military press"},
	"ohp":            {"shoulder press", "military press"},
	"pec deck":       {"butterfly"},
	"pec fly":        {"butterfly"},
	"seated row":     {"seated cable rows"},
	"chest fly":      {"dumbbell flyes", "butterfly"},
	"rdl":            {"romanian deadlift"},
	"chin up":        {"chin"},
	"abs crunch":     {"crunch"},
	"squat":          {"barbell squat"},
	"deadlift":       {"barbell deadlift"},
	"sentadilla":     {"sentadilla con barra"},
	"peso muerto":    {"peso muerto con barra"},
}

// plainName folds a name or a search for matching: lower case, accents dropped, and anything
// that is not a letter or digit turned into a space. It mirrors `plain` in the phone's
// exercises.ts.
func plainName(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		r = foldAccent(r)
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || (r >= 0x0370 && r <= 0xFFFF) {
			b.WriteRune(r)
		} else {
			b.WriteByte(' ')
		}
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

// foldAccent is the base letter of a Latin letter that NFD would split, so "máquina" and
// "maquina" read the same.
func foldAccent(r rune) rune {
	switch r {
	case 'à', 'á', 'â', 'ã', 'ä', 'å', 'ā', 'ă', 'ą':
		return 'a'
	case 'ç', 'ć', 'ĉ', 'ċ', 'č':
		return 'c'
	case 'ď':
		return 'd'
	case 'è', 'é', 'ê', 'ë', 'ē', 'ĕ', 'ė', 'ę', 'ě':
		return 'e'
	case 'ĝ', 'ğ', 'ġ', 'ģ':
		return 'g'
	case 'ĥ':
		return 'h'
	case 'ì', 'í', 'î', 'ï', 'ĩ', 'ī', 'ĭ', 'į':
		return 'i'
	case 'ĵ':
		return 'j'
	case 'ķ':
		return 'k'
	case 'ĺ', 'ļ', 'ľ':
		return 'l'
	case 'ñ', 'ń', 'ņ', 'ň':
		return 'n'
	case 'ò', 'ó', 'ô', 'õ', 'ö', 'ō', 'ŏ', 'ő':
		return 'o'
	case 'ŕ', 'ŗ', 'ř':
		return 'r'
	case 'ś', 'ŝ', 'ş', 'š':
		return 's'
	case 'ţ', 'ť':
		return 't'
	case 'ù', 'ú', 'û', 'ü', 'ũ', 'ū', 'ŭ', 'ů', 'ű', 'ų':
		return 'u'
	case 'ŵ':
		return 'w'
	case 'ý', 'ÿ', 'ŷ':
		return 'y'
	case 'ź', 'ż', 'ž':
		return 'z'
	case 'ё':
		return 'е'
	case 'й':
		return 'и'
	}
	return r
}

// searchTerms is the plain search followed by its everyday names, in preference order.
func searchTerms(query string) []string {
	q := plainName(query)
	if q == "" {
		return nil
	}
	return append([]string{q}, everydayNames[q]...)
}

// bareName is a plain name without its spaces and a plural s: "push up" is "Pushups".
func bareName(plain string) string {
	return strings.TrimSuffix(strings.ReplaceAll(plain, " ", ""), "s")
}

// nameRank is one name against one search term, 0 best to 3 worst, or -1 when it does not
// match: 0 exact (spaces and a plural s aside), 1 starts with the term, 2 a word
// starts with the term, 3 contains it ignoring spaces or every word of the term starts a word.
// It mirrors `rank` in exercises.ts.
func nameRank(name, term string) int {
	n := plainName(name)
	if bareName(n) == bareName(term) {
		return 0
	}
	if strings.HasPrefix(n, term) {
		return 1
	}
	if strings.Contains(" "+n, " "+term) {
		return 2
	}
	if strings.Contains(strings.ReplaceAll(n, " ", ""), strings.ReplaceAll(term, " ", "")) {
		return 3
	}
	words := strings.Split(n, " ")
	for _, q := range strings.Split(term, " ") {
		found := false
		for _, w := range words {
			if strings.HasPrefix(w, q) {
				found = true
				break
			}
		}
		if !found {
			return -1
		}
	}
	return 3
}

// bestNameRank is the smallest (tier, term) over a list of names.
func bestNameRank(names []string, terms []string) (int, int, bool) {
	bestTier, bestTerm, found := 0, 0, false
	for i, term := range terms {
		for _, name := range names {
			tier := nameRank(name, term)
			if tier < 0 {
				continue
			}
			if !found || tier < bestTier || (tier == bestTier && i < bestTerm) {
				bestTier, bestTerm, found = tier, i, true
			}
		}
	}
	return bestTier, bestTerm, found
}

// rankExercises keeps the exercises that answer a search, best first: by the best tier of both
// names (shown and English catalog), then names containing exactly what was typed, then by
// which search term matched (so "chest fly" puts Dumbbell Flyes before Butterfly), then by the
// folded name, so that capitals and accents do not move one, and id. When plainName leaves
// nothing of the query (for example "%"), only names containing the typed text are kept. The
// clients show the server's order as it comes.
func rankExercises(rows []models.Exercise, query string) []models.Exercise {
	terms := searchTerms(query)
	typed := strings.ToLower(query)
	hasTyped := typed != ""
	type hit struct {
		exercise models.Exercise
		exact    bool
		tier     int
		term     int
		sort     string
	}
	hits := make([]hit, 0, len(rows))
	for _, e := range rows {
		exact := hasTyped &&
			(strings.Contains(strings.ToLower(e.Name), typed) ||
				(e.CatalogName != "" && strings.Contains(strings.ToLower(e.CatalogName), typed)))
		if len(terms) == 0 {
			if exact {
				hits = append(hits, hit{exercise: e, exact: true, sort: plainName(e.Name)})
			}
			continue
		}
		names := []string{e.Name}
		if e.CatalogName != "" {
			names = append(names, e.CatalogName)
		}
		tier, term, ok := bestNameRank(names, terms)
		if ok {
			hits = append(hits, hit{exercise: e, exact: exact, tier: tier, term: term, sort: plainName(e.Name)})
		}
	}
	sort.Slice(hits, func(i, j int) bool {
		a, b := hits[i], hits[j]
		if a.tier != b.tier {
			return a.tier < b.tier
		}
		if a.exact != b.exact {
			return a.exact
		}
		if a.term != b.term {
			return a.term < b.term
		}
		if a.sort != b.sort {
			return a.sort < b.sort
		}
		if a.exercise.Name != b.exercise.Name {
			return a.exercise.Name < b.exercise.Name
		}
		return a.exercise.ID < b.exercise.ID
	})
	out := make([]models.Exercise, len(hits))
	for i, h := range hits {
		out[i] = h.exercise
	}
	return out
}

// searchList answers a query: it reads only the id and the names of the rows that pass the
// other filters, ranks them like the phone does, and loads the full rows for the shown page.
func (s *ExerciseStore) searchList(f ExerciseFilter, locale, sel string, selArgs []any, doneJoin string, doneArgs []any, where string, whereArgs []any) ([]models.Exercise, error) {
	join, joinArgs := translationJoin(locale)
	query := "SELECT e.id, " + localizedName + ", " + catalogName + " FROM exercises e" + join + doneJoin + " WHERE " + where
	args := make([]any, 0, len(joinArgs)+len(doneArgs)+len(whereArgs))
	args = append(args, joinArgs...)
	args = append(args, doneArgs...)
	args = append(args, whereArgs...)
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	candidates := []models.Exercise{}
	for rows.Next() {
		var e models.Exercise
		if err := rows.Scan(&e.ID, &e.Name, &e.CatalogName); err != nil {
			rows.Close()
			return nil, err
		}
		candidates = append(candidates, e)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}

	ranked := rankExercises(candidates, f.Query)
	offset := f.offset()
	if offset < 0 {
		offset = 0
	}
	if offset > len(ranked) {
		offset = len(ranked)
	}
	end := len(ranked)
	if f.Limit >= 0 && offset+f.Limit < end {
		end = offset + f.Limit
	}
	page := ranked[offset:end]
	if len(page) == 0 {
		return []models.Exercise{}, nil
	}

	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(page)), ",")
	q := sel + " WHERE e.id IN (" + placeholders + ")"
	pageArgs := make([]any, 0, len(selArgs)+len(page))
	pageArgs = append(pageArgs, selArgs...)
	for _, e := range page {
		pageArgs = append(pageArgs, e.ID)
	}
	rows, err = s.db.Query(q, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byID := make(map[int64]models.Exercise, len(page))
	for rows.Next() {
		var e models.Exercise
		if err := scanExercise(rows, &e); err != nil {
			return nil, err
		}
		byID[e.ID] = e
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	exercises := make([]models.Exercise, 0, len(page))
	for _, e := range page {
		if full, ok := byID[e.ID]; ok {
			exercises = append(exercises, full)
		}
	}
	return exercises, nil
}
