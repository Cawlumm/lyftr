package stores

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/oedb"
)

// snapHost is a fake snapshot publisher: a manifest plus content-addressed locale files.
// Every mutator (setUpstream, setRev, setLocales, addEnglish) republishes with a newer
// generated_at, as a real publisher does when the catalog changes.
type snapHost struct {
	srv *httptest.Server

	mu       sync.Mutex
	upstream int
	codes    []string
	rev      int
	extra    []oedb.Exercise
	locales  map[string][]oedb.Exercise
	gen      time.Time
	pub      *time.Time // published_at heartbeat; nil omits the field
	// tamper edits the manifest after it is built; files edits a locale's body after hashing.
	tamper  func(m map[string]any)
	files   map[string][]byte
	etag    string
	version int
	hang    bool
	failing bool
	// failCodes makes a locale's data file answer 500 while the manifest stays healthy.
	failCodes map[string]bool
	reqs      []string
}

// newSnapHost publishes upstream English exercises and a translation of each in every other
// listed locale. English is always published.
func newSnapHost(t *testing.T, upstream int, locales ...string) *snapHost {
	t.Helper()
	h := &snapHost{upstream: upstream, codes: locales, gen: time.Now().UTC().Truncate(time.Second)}
	h.build()
	h.srv = httptest.NewServer(http.HandlerFunc(h.serve))
	t.Cleanup(h.srv.Close)
	return h
}

func (h *snapHost) url() string { return h.srv.URL + "/v1" }

// build regenerates every locale from the host's settings and republishes. Callers hold h.mu
// or have not started serving.
func (h *snapHost) build() {
	suffix := ""
	if h.rev > 0 {
		suffix = fmt.Sprintf(" r%d", h.rev)
	}
	h.locales = map[string][]oedb.Exercise{}
	var en []oedb.Exercise
	for i := 0; i < h.upstream; i++ {
		en = append(en, catalogExercise(fmt.Sprintf("uuid-%03d", i), fmt.Sprintf("Exercise %03d", i)+suffix))
	}
	en = append(en, h.extra...)
	h.locales["en"] = en
	for _, l := range h.codes {
		if l == "en" {
			continue
		}
		var items []oedb.Exercise
		for _, e := range en {
			items = append(items, served(e.ID, l+" "+e.ID+suffix, l, []string{"Uno.", "Dos."}, l))
		}
		h.locales[l] = items
	}
	h.publish()
}

// change applies edit and republishes one second newer.
func (h *snapHost) change(edit func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	edit()
	h.gen = h.gen.Add(time.Second)
	h.build()
}

func (h *snapHost) setUpstream(n int)      { h.change(func() { h.upstream = n }) }
func (h *snapHost) setRev(n int)           { h.change(func() { h.rev = n }) }
func (h *snapHost) setLocales(l ...string) { h.change(func() { h.codes = l }) }
func (h *snapHost) addEnglish(e ...oedb.Exercise) {
	h.change(func() { h.extra = append(h.extra, e...) })
}

// setFailing makes every request answer 500.
func (h *snapHost) setFailing(v bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.failing = v
}

// failLocale makes the data file of one locale answer 500.
func (h *snapHost) failLocale(code string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.failCodes == nil {
		h.failCodes = map[string]bool{}
	}
	h.failCodes[code] = true
}

// publish rebuilds files and manifest from h.locales and h.gen.
func (h *snapHost) publish() {
	h.files = map[string][]byte{}
	var ls []map[string]any
	for code, items := range h.locales {
		body, _ := json.Marshal(map[string]any{"exercises": items, "total": len(items)})
		sum := sha256.Sum256(body)
		sh := hex.EncodeToString(sum[:])
		name := "exercises." + code + "." + sh[:16] + ".json"
		h.files["/v1/"+name] = body
		ls = append(ls, map[string]any{"code": code, "file": name, "total": len(items), "sha256": sh})
	}
	m := map[string]any{"schema_version": 1, "generated_at": h.gen.Format(time.RFC3339), "source": "https://github.com/example/catalog", "locales": ls}
	if h.pub != nil {
		m["published_at"] = h.pub.Format(time.RFC3339)
	}
	if h.tamper != nil {
		h.tamper(m)
	}
	h.version++
	h.etag = fmt.Sprintf(`"m%d"`, h.version)
	b, _ := json.Marshal(m)
	h.files["/v1/manifest.json"] = b
}

func (h *snapHost) serve(w http.ResponseWriter, r *http.Request) {
	h.mu.Lock()
	hang, failing := h.hang, h.failing
	for code := range h.failCodes {
		if strings.HasPrefix(strings.TrimPrefix(r.URL.Path, "/v1/"), "exercises."+code+".") {
			failing = true
		}
	}
	h.reqs = append(h.reqs, r.URL.Path)
	body, ok := h.files[r.URL.Path]
	etag := h.etag
	h.mu.Unlock()
	if hang {
		<-r.Context().Done()
		return
	}
	if failing {
		http.Error(w, "down", http.StatusInternalServerError)
		return
	}
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "text/plain")
	if r.URL.Path == "/v1/manifest.json" {
		if r.Header.Get("If-None-Match") == etag {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", etag)
	}
	_, _ = w.Write(body)
}

func (h *snapHost) fileRequests() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	n := 0
	for _, p := range h.reqs {
		if p != "/v1/manifest.json" {
			n++
		}
	}
	return n
}

func (h *snapHost) manifestRequests() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	n := 0
	for _, p := range h.reqs {
		if p == "/v1/manifest.json" {
			n++
		}
	}
	return n
}

// storeOver is an empty database whose catalog pass reads from hosts, in order.
func storeOver(t *testing.T, hosts ...*snapHost) *ExerciseStore {
	t.Helper()
	s := NewExerciseStore(testDB(t))
	s.UseSnapshot(snapshotOf(hosts...))
	return s
}

func snapshotOf(hosts ...*snapHost) *oedb.Snapshot {
	var urls []string
	for _, h := range hosts {
		urls = append(urls, h.url())
	}
	return oedb.NewSnapshot(urls, "test")
}

// catalogStore is an empty database wired to a fresh host publishing upstream exercises.
func catalogStore(t *testing.T, upstream int, locales ...string) (*ExerciseStore, *snapHost) {
	t.Helper()
	h := newSnapHost(t, upstream, locales...)
	return storeOver(t, h), h
}

// syncStore is a catalogStore that already holds every upstream exercise in English.
func syncStore(t *testing.T, held int, locales ...string) (*ExerciseStore, *snapHost) {
	t.Helper()
	s, h := catalogStore(t, held, locales...)
	holdEnglish(t, s, held)
	return s, h
}

// restarted is a second store over s's database and host: the same install after a process
// restart.
func restarted(s *ExerciseStore, h *snapHost) *ExerciseStore {
	r := NewExerciseStore(s.db)
	r.UseSnapshot(snapshotOf(h))
	return r
}

func holdEnglish(t *testing.T, s *ExerciseStore, n int) {
	t.Helper()
	items := make([]oedb.Exercise, n)
	for i := range items {
		items[i] = catalogExercise(fmt.Sprintf("uuid-%03d", i), fmt.Sprintf("Exercise %03d", i))
	}
	materialize(t, s, "en", items...)
}

func localID(t *testing.T, s *ExerciseStore, oedbID string) int64 {
	t.Helper()
	var id int64
	if err := s.db.QueryRow(`SELECT id FROM exercises WHERE oedb_id = ?`, oedbID).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func captureLog(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	return &buf
}

func dumpCatalog(t *testing.T, s *ExerciseStore) string {
	t.Helper()
	var out strings.Builder
	rows, err := s.db.Query(`SELECT oedb_id, name, muscle_group, secondary_muscles, category, equipment, description, image_url, slug, COALESCE(upstream_missing_at, '')
		FROM exercises ORDER BY oedb_id`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var c [10]string
		if err := rows.Scan(&c[0], &c[1], &c[2], &c[3], &c[4], &c[5], &c[6], &c[7], &c[8], &c[9]); err != nil {
			t.Fatal(err)
		}
		fmt.Fprintln(&out, c)
	}
	rows.Close()
	tr, err := s.db.Query(`SELECT e.oedb_id, t.locale, t.name, t.description, t.origin FROM exercise_translations t
		JOIN exercises e ON e.id = t.exercise_id ORDER BY e.oedb_id, t.locale`)
	if err != nil {
		t.Fatal(err)
	}
	defer tr.Close()
	for tr.Next() {
		var c [5]string
		if err := tr.Scan(&c[0], &c[1], &c[2], &c[3], &c[4]); err != nil {
			t.Fatal(err)
		}
		fmt.Fprintln(&out, c)
	}
	return out.String()
}
