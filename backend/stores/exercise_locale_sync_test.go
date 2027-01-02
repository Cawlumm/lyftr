package stores

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
	"github.com/Cawlumm/lyftr-backend/oedb"
)

func TestSyncCatalog_FillsEveryHeldRow(t *testing.T) {
	s, _ := syncStore(t, 250, "es")

	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := countRows(t, s.db, `SELECT COUNT(*) FROM exercise_translations WHERE locale = 'es'`); got != 250 {
		t.Errorf("es translations = %d, want 250", got)
	}
	id := localID(t, s, "uuid-007")
	if got := mustGet(t, s, id, "es").Name; got != "es uuid-007" {
		t.Errorf("Get(es).Name = %q, want the Spanish name", got)
	}
	if got := mustGet(t, s, id, "en").Name; got != "Exercise 007" {
		t.Errorf("Get(en).Name = %q: the English base must be untouched", got)
	}
}

func TestSyncCatalog_SyncsEveryLanguageTheCatalogLists(t *testing.T) {
	s, h := syncStore(t, 5, "es", "pt")

	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	if h.manifestRequests() != 1 || h.fileRequests() != 3 {
		t.Errorf("requests: manifest=%d files=%d, want 1 and 3 (en, es, pt)", h.manifestRequests(), h.fileRequests())
	}
	for _, l := range []string{"es", "pt"} {
		if got := countRows(t, s.db, `SELECT COUNT(*) FROM exercise_translations WHERE locale = ?`, l); got != 5 {
			t.Errorf("%s translations = %d, want 5", l, got)
		}
	}
	if got := mustGet(t, s, localID(t, s, "uuid-002"), "pt").Name; got != "pt uuid-002" {
		t.Errorf("Get(pt).Name = %q, want the Portuguese name", got)
	}
}

func TestSyncCatalog_RegionalAndBaseBothSurvive(t *testing.T) {
	s, _ := syncStore(t, 3, "es", "es-MX")

	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	id := localID(t, s, "uuid-001")
	if got := mustGet(t, s, id, "es").Name; got != "es uuid-001" {
		t.Errorf("Get(es).Name = %q, want the es name", got)
	}
	if got := mustGet(t, s, id, "es-MX").Name; got != "es-MX uuid-001" {
		t.Errorf("Get(es-MX).Name = %q, want the es-MX name", got)
	}
	if got := mustGet(t, s, id, "en").Name; got != "Exercise 001" {
		t.Errorf("Get(en).Name = %q, want English", got)
	}
}

func TestSyncCatalog_NormalizesTheManifestsLocaleSpelling(t *testing.T) {
	s, _ := syncStore(t, 3, "pt-br")

	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := countRows(t, s.db, `SELECT COUNT(*) FROM exercise_translations WHERE locale = 'pt-BR'`); got != 3 {
		t.Errorf("pt-BR translations = %d, want 3 stored under the normalized code", got)
	}
	if got := countRows(t, s.db, `SELECT COUNT(*) FROM exercise_translations WHERE locale = 'pt-br'`); got != 0 {
		t.Errorf("pt-br translations = %d, want none under the raw spelling", got)
	}
}

func TestSyncCatalog_UnreachableManifestSyncsNothing(t *testing.T) {
	s, h := syncStore(t, 3, "es")
	h.setFailing(true)

	_, err := s.syncCatalog(t.Context())
	if !errors.Is(err, ErrCatalogUnreachable) {
		t.Fatalf("err = %v, want ErrCatalogUnreachable", err)
	}
	if got := h.fileRequests(); got != 0 {
		t.Errorf("file requests = %d, want 0", got)
	}
	if got := countRows(t, s.db, `SELECT COUNT(*) FROM exercise_translations WHERE locale <> 'en'`); got != 0 {
		t.Errorf("non-English translations = %d, want 0", got)
	}
	if got := countRows(t, s.db, `SELECT COUNT(*) FROM exercises`); got != 3 {
		t.Errorf("exercises = %d, want 3 untouched", got)
	}
}

// A snapshot is validated whole before anything is written, so one language's file failing
// leaves the database as it was instead of a half-imported catalog.
func TestSyncCatalog_OneLocaleFileFailingAppliesNothing(t *testing.T) {
	s, h := catalogStore(t, 5, "es", "pt")
	h.failLocale("es")

	n, err := s.syncCatalog(t.Context())
	if !errors.Is(err, ErrCatalogUnreachable) {
		t.Fatalf("err = %v, want ErrCatalogUnreachable", err)
	}
	if n != 0 {
		t.Errorf("recorded = %d, want 0", n)
	}
	if got := countRows(t, s.db, `SELECT COUNT(*) FROM exercises`); got != 0 {
		t.Errorf("exercises = %d, want none from a snapshot that did not validate", got)
	}
	if got := countRows(t, s.db, `SELECT COUNT(*) FROM exercise_translations`); got != 0 {
		t.Errorf("translations = %d, want none", got)
	}
}

func TestSyncCatalog_EmptyUpstreamWritesNothing(t *testing.T) {
	s, h := catalogStore(t, 0, "es")

	n, err := s.syncCatalog(t.Context())
	if err != nil || n != 0 {
		t.Fatalf("syncCatalog = %d, %v, want 0, nil", n, err)
	}
	if h.manifestRequests() != 1 {
		t.Errorf("manifest requests = %d, want 1", h.manifestRequests())
	}
	if got := countRows(t, s.db, "SELECT COUNT(*) FROM exercises"); got != 0 {
		t.Errorf("exercises = %d, want 0", got)
	}
}

func TestSyncCatalog_EmptyDBImportsEveryExerciseAndItsTranslations(t *testing.T) {
	s, h := catalogStore(t, 250, "es")

	n, err := s.syncCatalog(t.Context())
	if err != nil || n != 250 {
		t.Fatalf("syncCatalog = %d, %v, want 250, nil", n, err)
	}
	if got := countRows(t, s.db, "SELECT COUNT(*) FROM exercises"); got != 250 {
		t.Errorf("exercises = %d, want 250", got)
	}
	if got := countRows(t, s.db, "SELECT COUNT(*) FROM exercise_translations WHERE locale = 'es'"); got != 250 {
		t.Errorf("es translations = %d, want 250", got)
	}
	id := localID(t, s, "uuid-007")
	if got := mustGet(t, s, id, "es").Name; got != "es uuid-007" {
		t.Errorf("Get(es).Name = %q, want the es name", got)
	}
	if got := mustGet(t, s, id, "en").Name; got != "Exercise 007" {
		t.Errorf("Get(en).Name = %q, want English", got)
	}
	if h.manifestRequests() != 1 || h.fileRequests() != 2 {
		t.Errorf("requests: manifest=%d files=%d, want 1 and 2", h.manifestRequests(), h.fileRequests())
	}
}

func TestSyncCatalog_SecondPassIsIdempotent(t *testing.T) {
	s, h := catalogStore(t, 250, "es")
	ids := func() map[string]int64 {
		m := map[string]int64{}
		rows, err := s.db.Query("SELECT oedb_id, id FROM exercises")
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		for rows.Next() {
			var k string
			var v int64
			if err := rows.Scan(&k, &v); err != nil {
				t.Fatal(err)
			}
			m[k] = v
		}
		return m
	}

	n1, err := s.syncCatalog(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	first := ids()
	h.change(func() {}) // a newer manifest over the same content, so the second pass really imports
	n2, err := s.syncCatalog(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	second := ids()
	if n1 != 250 || n2 != 250 {
		t.Errorf("recorded = %d then %d, want 250 both times", n1, n2)
	}
	if len(first) != 250 || len(second) != 250 {
		t.Fatalf("rows = %d then %d, want 250", len(first), len(second))
	}
	for k, v := range first {
		if second[k] != v {
			t.Errorf("%s moved from local id %d to %d", k, v, second[k])
		}
	}
	if got := countRows(t, s.db, "SELECT COUNT(*) FROM exercise_translations WHERE locale = 'es'"); got != 250 {
		t.Errorf("es translations = %d, want 250", got)
	}
}

func TestSyncCatalog_ImportsInTransactionsOfAtMostOnePage(t *testing.T) {
	s, _ := catalogStore(t, 250)
	if _, err := s.db.Exec("CREATE TRIGGER t BEFORE INSERT ON exercises WHEN NEW.oedb_id = 'uuid-150' BEGIN SELECT RAISE(ABORT, 'boom'); END"); err != nil {
		t.Fatal(err)
	}

	_, err := s.syncCatalog(t.Context())
	if err == nil || errors.Is(err, ErrCatalogUnreachable) {
		t.Fatalf("err = %v, want a database error, not ErrCatalogUnreachable", err)
	}
	if got := countRows(t, s.db, "SELECT COUNT(*) FROM exercises"); got != 100 {
		t.Errorf("exercises = %d, want exactly the first committed chunk of 100", got)
	}
	if got := countRows(t, s.db, "SELECT COUNT(*) FROM exercises WHERE oedb_id = 'uuid-099'"); got != 1 {
		t.Errorf("uuid-099 missing: the first chunk must have committed")
	}

	if _, err := s.db.Exec("DROP TRIGGER t"); err != nil {
		t.Fatal(err)
	}
	n, err := s.syncCatalog(t.Context())
	if err != nil || n != 250 {
		t.Fatalf("retry = %d, %v, want 250, nil", n, err)
	}
	if got := countRows(t, s.db, "SELECT COUNT(*) FROM exercises"); got != 250 {
		t.Errorf("exercises = %d after retry, want 250", got)
	}
}

func TestSyncCatalog_BulkImportSkipsADuplicateUpstreamName(t *testing.T) {
	s, h := catalogStore(t, 2, "es")
	h.addEnglish(catalogExercise("uuid-dup", "Exercise 000"))

	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	first := localID(t, s, "uuid-000")
	h.change(func() {})
	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := countRows(t, s.db, "SELECT COUNT(*) FROM exercises"); got != 2 {
		t.Errorf("exercises = %d, want 2", got)
	}
	if got := countRows(t, s.db, "SELECT COUNT(*) FROM exercises WHERE oedb_id = 'uuid-dup'"); got != 0 {
		t.Errorf("the duplicate name was imported as its own row")
	}
	if got := localID(t, s, "uuid-000"); got != first {
		t.Errorf("uuid-000 moved from %d to %d", first, got)
	}
}

func TestRunCatalogSync_RunsAtStartAndRepeatsUntilCancelled(t *testing.T) {
	s, h := syncStore(t, 2)

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan struct{})
	go func() {
		s.RunCatalogSync(ctx, 10*time.Millisecond)
		close(done)
	}()
	waitFor(t, func() bool { return h.manifestRequests() >= 2 })
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("RunCatalogSync did not return after cancel")
	}
}

func TestRunCatalogSync_WithoutCatalogReturnsImmediately(t *testing.T) {
	s := NewExerciseStore(testDB(t))
	done := make(chan struct{})
	go func() {
		s.RunCatalogSync(t.Context(), time.Hour)
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("RunCatalogSync blocked with no catalog")
	}
}

func waitFor(t *testing.T, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatal("condition not reached in time")
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestRetryDelay_StepsUpThenHoldsAndNeverExceedsTheInterval(t *testing.T) {
	cases := []struct {
		failures int
		every    time.Duration
		want     time.Duration
	}{
		{0, CatalogSyncInterval, time.Minute},
		{1, CatalogSyncInterval, 5 * time.Minute},
		{2, CatalogSyncInterval, 30 * time.Minute},
		{9, CatalogSyncInterval, 30 * time.Minute},
		{0, 10 * time.Second, 10 * time.Second},
	}
	for _, c := range cases {
		if got := retryDelay(c.failures, c.every); got != c.want {
			t.Errorf("retryDelay(%d, %s) = %s, want %s", c.failures, c.every, got, c.want)
		}
	}
}

func TestRunCatalogSync_RetriesSoonAfterAFailedPassNotAfterTheFullInterval(t *testing.T) {
	old := catalogRetryBackoff
	catalogRetryBackoff = []time.Duration{5 * time.Millisecond}
	t.Cleanup(func() { catalogRetryBackoff = old })

	s, h := syncStore(t, 2, "es")
	h.failLocale("es")

	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); s.RunCatalogSync(ctx, time.Hour) }()
	// The loop reads catalogRetryBackoff, which the cleanup above restores: stop it first.
	defer func() { cancel(); <-done }()

	// A one-hour interval would never repeat inside the test; only the backoff can.
	waitFor(t, func() bool { return h.manifestRequests() >= 3 })
}

func TestRunCatalogSync_BacksOffToTheFullIntervalOnceAPassIsClean(t *testing.T) {
	old := catalogRetryBackoff
	catalogRetryBackoff = []time.Duration{5 * time.Millisecond}
	t.Cleanup(func() { catalogRetryBackoff = old })

	s, h := syncStore(t, 2, "es")

	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); s.RunCatalogSync(ctx, time.Hour) }()
	// The loop reads catalogRetryBackoff, which the cleanup above restores: stop it first.
	defer func() { cancel(); <-done }()

	waitFor(t, func() bool { return h.manifestRequests() >= 1 && h.fileRequests() >= 2 })
	time.Sleep(100 * time.Millisecond)
	if got := h.manifestRequests(); got != 1 {
		t.Errorf("manifest requests = %d after a clean pass, want 1: a clean pass must wait the full interval", got)
	}
}

func TestSyncCatalog_SecondPassAppliesUpstreamChanges(t *testing.T) {
	s, h := syncStore(t, 3, "es")

	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	h.setRev(1)
	h.setLocales("es", "pt")
	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	id := localID(t, s, "uuid-001")
	if got := mustGet(t, s, id, "es").Name; got != "es uuid-001 r1" {
		t.Errorf("Get(es).Name = %q, want the second pass's name", got)
	}
	if got := mustGet(t, s, id, "en").Name; got != "Exercise 001 r1" {
		t.Errorf("Get(en).Name = %q, want the second pass's name", got)
	}
	if got := countRows(t, s.db, `SELECT COUNT(*) FROM exercise_translations WHERE locale = 'pt'`); got != 3 {
		t.Errorf("pt translations = %d, want 3 from the newly listed locale", got)
	}
}

func TestSyncCatalog_SnapshotReadHasADeadline(t *testing.T) {
	old := localeSyncTimeout
	localeSyncTimeout = 50 * time.Millisecond
	t.Cleanup(func() { localeSyncTimeout = old })

	s, h := catalogStore(t, 2, "es")
	holdEnglish(t, s, 2)
	h.mu.Lock()
	h.hang = true
	h.mu.Unlock()

	start := time.Now()
	_, err := s.syncCatalog(t.Context())
	if !errors.Is(err, ErrCatalogUnreachable) || !strings.Contains(err.Error(), "deadline") {
		t.Fatalf("err = %v, want ErrCatalogUnreachable naming the deadline", err)
	}
	if time.Since(start) > 2*time.Second {
		t.Errorf("read took %s, want it cut off by the deadline", time.Since(start))
	}
	if got := countRows(t, s.db, `SELECT COUNT(*) FROM exercise_translations WHERE locale <> 'en'`); got != 0 {
		t.Errorf("non-English translations = %d, want 0", got)
	}
}

func TestSyncCatalog_RefusesASecondPassWhileOneRuns(t *testing.T) {
	s, h := syncStore(t, 3, "es")
	s.syncing.Store(true)

	_, err := s.syncCatalog(context.Background())
	if !errors.Is(err, ErrSyncRunning) {
		t.Fatalf("err = %v, want ErrSyncRunning", err)
	}
	if n := h.manifestRequests() + h.fileRequests(); n != 0 {
		t.Errorf("a refused pass made %d upstream requests, want none", n)
	}

	s.syncing.Store(false)
	if _, err := s.syncCatalog(context.Background()); err != nil {
		t.Fatalf("pass after the flag cleared: %v", err)
	}
	if s.syncing.Load() {
		t.Error("the flag was left held after a pass")
	}
}

func TestCacheStatus_NothingKnownBeforeAPass(t *testing.T) {
	s := NewExerciseStore(testDB(t))
	st, err := s.CacheStatus()
	if err != nil {
		t.Fatal(err)
	}
	if st.LastSyncedAt != nil || st.LastAttemptAt != nil || st.NextAttemptAt != nil || st.LastFailure != nil {
		t.Errorf("status = %+v, want every time and the reason unknown", st)
	}
	if st.LastFailed || st.Syncing || st.Count != 0 {
		t.Errorf("status = %+v, want not failed, not syncing, count 0", st)
	}
}

func TestSyncCatalog_CleanPassRecordsSuccess(t *testing.T) {
	s, _ := syncStore(t, 2)
	before := time.Now()
	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	after := time.Now()
	st, _ := s.CacheStatus()
	if st.LastAttemptAt == nil || st.LastSyncedAt == nil {
		t.Fatalf("status = %+v, want both times set", st)
	}
	for _, ts := range []*time.Time{st.LastAttemptAt, st.LastSyncedAt} {
		if ts.Before(before) || ts.After(after) {
			t.Errorf("time %s outside [%s, %s]", ts, before, after)
		}
		if ts.Location() != time.UTC {
			t.Errorf("time %s is not UTC", ts)
		}
	}
	if st.LastAttemptAt.After(*st.LastSyncedAt) {
		t.Errorf("attempt %s after success %s", st.LastAttemptAt, st.LastSyncedAt)
	}
	if st.LastFailed || st.LastFailure != nil || st.Syncing {
		t.Errorf("status = %+v, want clean and idle", st)
	}
}

func TestSyncCatalog_UnreachableFailureKeepsLastSuccess(t *testing.T) {
	s, h := syncStore(t, 2)
	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	first, _ := s.CacheStatus()

	h.setFailing(true)
	time.Sleep(2 * time.Millisecond)
	if _, err := s.syncCatalog(t.Context()); !errors.Is(err, ErrCatalogUnreachable) {
		t.Fatalf("err = %v, want unreachable", err)
	}
	st, _ := s.CacheStatus()
	if !st.LastFailed || st.LastFailure == nil || *st.LastFailure != "unreachable" {
		t.Fatalf("status = %+v, want failed unreachable", st)
	}
	if !st.LastSyncedAt.Equal(*first.LastSyncedAt) {
		t.Errorf("LastSyncedAt moved to %s on a failed pass, want %s", st.LastSyncedAt, first.LastSyncedAt)
	}
	if !st.LastAttemptAt.After(*first.LastAttemptAt) {
		t.Errorf("LastAttemptAt = %s, want after %s", st.LastAttemptAt, first.LastAttemptAt)
	}

	h.setFailing(false)
	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	st, _ = s.CacheStatus()
	if st.LastFailed || st.LastFailure != nil {
		t.Errorf("status = %+v, want the failure cleared by a clean pass", st)
	}
}

func TestSyncCatalog_DatabaseFailureIsOther(t *testing.T) {
	s, _ := catalogStore(t, 250)
	if _, err := s.db.Exec("CREATE TRIGGER t BEFORE INSERT ON exercises WHEN NEW.oedb_id = 'uuid-150' BEGIN SELECT RAISE(ABORT, 'boom'); END"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.syncCatalog(t.Context()); err == nil {
		t.Fatal("want an error")
	}
	st, _ := s.CacheStatus()
	if !st.LastFailed || st.LastFailure == nil || *st.LastFailure != "other" {
		t.Errorf("status = %+v, want failed other", st)
	}
}

func TestSyncCatalog_RefusedPassRecordsNothing(t *testing.T) {
	s, _ := syncStore(t, 1)
	s.syncing.Store(true)
	if _, err := s.syncCatalog(t.Context()); !errors.Is(err, ErrSyncRunning) {
		t.Fatalf("err = %v, want ErrSyncRunning", err)
	}
	st, _ := s.CacheStatus()
	if st.LastAttemptAt != nil || st.LastFailed {
		t.Errorf("status = %+v, want a refused pass to record nothing", st)
	}
	if !st.Syncing {
		t.Error("Syncing = false, want it read from the running flag")
	}
}

func TestCacheStatus_ReportsRunningDuringAPassAndReleasesAfter(t *testing.T) {
	h := newSnapHost(t, 2)
	release := make(chan struct{})
	started := make(chan struct{}, 1)
	gate := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "manifest.json") {
			select {
			case started <- struct{}{}:
			default:
			}
			<-release
		}
		h.serve(w, r)
	}))
	defer gate.Close()
	s := NewExerciseStore(testDB(t))
	s.UseSnapshot(oedb.NewSnapshot([]string{gate.URL + "/v1"}, "test"))

	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = s.syncCatalog(t.Context())
	}()
	<-started
	st, _ := s.CacheStatus()
	if !st.Syncing || st.LastAttemptAt != nil {
		t.Errorf("mid-pass status = %+v, want syncing with no attempt recorded yet", st)
	}
	close(release)
	<-done
	st, _ = s.CacheStatus()
	if st.Syncing || st.LastSyncedAt == nil {
		t.Errorf("after status = %+v, want idle and synced", st)
	}
}

func TestRunCatalogSync_SchedulesNextAttempt(t *testing.T) {
	t.Run("clean pass waits the full interval", func(t *testing.T) {
		s, _ := syncStore(t, 2)
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		go s.RunCatalogSync(ctx, time.Hour)
		waitFor(t, func() bool {
			st, _ := s.CacheStatus()
			return st.LastSyncedAt != nil && st.NextAttemptAt != nil
		})
		st, _ := s.CacheStatus()
		if st.NextAttemptAt.Before(st.LastSyncedAt.Add(time.Hour-time.Second)) || st.NextAttemptAt.After(time.Now().Add(time.Hour)) {
			t.Errorf("next = %s, want about an hour after %s", st.NextAttemptAt, st.LastSyncedAt)
		}
	})
	t.Run("failed pass waits the retry delay", func(t *testing.T) {
		old := catalogRetryBackoff
		catalogRetryBackoff = []time.Duration{30 * time.Minute}
		t.Cleanup(func() { catalogRetryBackoff = old })
		s, h := syncStore(t, 2)
		h.setFailing(true)
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		go s.RunCatalogSync(ctx, time.Hour)
		waitFor(t, func() bool {
			st, _ := s.CacheStatus()
			return st.NextAttemptAt != nil
		})
		st, _ := s.CacheStatus()
		if d := time.Until(*st.NextAttemptAt); d < 29*time.Minute || d > 30*time.Minute {
			t.Errorf("next in %s, want about 30m, not the full hour", d)
		}
		if st.LastFailure == nil || *st.LastFailure != "unreachable" {
			t.Errorf("status = %+v, want unreachable", st)
		}
	})
}

func TestRefreshCached_SurvivesACancelledCaller(t *testing.T) {
	s, h := syncStore(t, 3, "es")
	ctx, cancel := context.WithCancel(t.Context())
	cancel()

	n, err := s.RefreshCached(ctx)
	if err != nil || n != 3 {
		t.Fatalf("RefreshCached(cancelled ctx) = %d, %v; want 3, nil", n, err)
	}
	if h.fileRequests() == 0 || countRows(t, s.db, `SELECT COUNT(*) FROM exercise_translations WHERE locale = 'es'`) != 3 {
		t.Error("translations were not refreshed after the caller gave up")
	}
	if st, _ := s.CacheStatus(); st.LastFailure != nil {
		t.Errorf("a cancelled caller was recorded as a failure: %v", *st.LastFailure)
	}
}

func TestSyncCatalog_PanicIsAFailedPassNotACrash(t *testing.T) {
	s, _ := syncStore(t, 2, "es")
	real := s.db
	s.db = nil // purgeDroppedLocales dereferences it

	_, err := s.syncCatalog(t.Context())
	s.db = real
	if err == nil || !strings.Contains(err.Error(), "panicked") {
		t.Fatalf("err = %v, want a recovered panic", err)
	}
	st, _ := s.CacheStatus()
	if st.LastFailure == nil || st.LastSyncedAt != nil {
		t.Errorf("status = %+v, want a recorded failure and no clean sync", st)
	}
	if st.Syncing {
		t.Error("the single-flight flag stayed set after a panic")
	}
}

func TestBootSkip(t *testing.T) {
	now := time.Date(2026, 11, 6, 12, 0, 0, 0, time.UTC)
	at := func(d time.Duration) *time.Time { v := now.Add(-d); return &v }
	unreachable := syncFailureUnreachable
	builtIn := oedb.BuiltInSource
	cases := []struct {
		name string
		st   models.ExerciseCacheStatus
		held bool
		skip bool
	}{
		{"fresh", models.ExerciseCacheStatus{LastSyncedAt: at(time.Hour)}, true, true},
		{"never synced", models.ExerciseCacheStatus{}, true, false},
		{"stale", models.ExerciseCacheStatus{LastSyncedAt: at(CatalogSyncInterval)}, true, false},
		{"last pass failed", models.ExerciseCacheStatus{LastSyncedAt: at(time.Hour), LastFailure: &unreachable}, true, false},
		{"catalog not held", models.ExerciseCacheStatus{LastSyncedAt: at(time.Hour)}, false, false},
		{"a catalog of its own after the built-in list", models.ExerciseCacheStatus{LastSyncedAt: at(time.Hour), CatalogSource: &builtIn}, true, false},
		{"stamp in the future", models.ExerciseCacheStatus{LastSyncedAt: at(-time.Hour)}, true, false},
	}
	for _, c := range cases {
		next, skip := bootSkip(c.st, c.held, now, CatalogSyncInterval)
		if skip != c.skip {
			t.Errorf("%s: skip = %v, want %v", c.name, skip, c.skip)
		}
		if skip && !next.Equal(c.st.LastSyncedAt.Add(CatalogSyncInterval)) {
			t.Errorf("%s: next = %s, want the last pass plus the interval", c.name, next)
		}
	}
}

func TestRunCatalogSync_RestartAfterAFreshPassSkipsTheBootPass(t *testing.T) {
	s, h := syncStore(t, 2, "es")
	if _, err := s.syncCatalog(t.Context()); err != nil {
		t.Fatal(err)
	}
	before, _ := s.CacheStatus()

	r := restarted(s, h)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go r.RunCatalogSync(ctx, time.Hour)
	waitFor(t, func() bool {
		st, _ := r.CacheStatus()
		return st.NextAttemptAt != nil
	})
	time.Sleep(50 * time.Millisecond)
	if got := h.manifestRequests(); got != 1 {
		t.Errorf("manifest requests = %d, want 1: the restart must not sync again", got)
	}
	st, _ := r.CacheStatus()
	if st.LastSyncedAt == nil || !st.LastSyncedAt.Equal(*before.LastSyncedAt) {
		t.Errorf("last_synced_at after restart = %v, want the persisted %s", st.LastSyncedAt, before.LastSyncedAt)
	}
	if st.LastAttemptAt == nil || !st.LastAttemptAt.Equal(*before.LastAttemptAt) || st.LastFailed {
		t.Errorf("status after restart = %+v, want the persisted clean attempt", st)
	}
	if want := before.LastSyncedAt.Add(time.Hour); !st.NextAttemptAt.Equal(want) {
		t.Errorf("next = %s, want %s", st.NextAttemptAt, want)
	}
}

func TestRunCatalogSync_RestartSyncsWhenTheBootPassIsDue(t *testing.T) {
	cases := map[string]func(t *testing.T, s *ExerciseStore){
		"stale": func(t *testing.T, s *ExerciseStore) {
			old := time.Now().Add(-2 * time.Hour).UTC().Format(time.RFC3339Nano)
			if _, err := s.db.Exec(`UPDATE catalog_sync SET last_synced_at = ?`, old); err != nil {
				t.Fatal(err)
			}
		},
		"last pass failed": func(t *testing.T, s *ExerciseStore) {
			if _, err := s.db.Exec(`UPDATE catalog_sync SET last_failure = 'unreachable'`); err != nil {
				t.Fatal(err)
			}
		},
		"translations gone": func(t *testing.T, s *ExerciseStore) {
			if _, err := s.db.Exec(`DELETE FROM exercise_translations`); err != nil {
				t.Fatal(err)
			}
		},
	}
	for name, mutate := range cases {
		t.Run(name, func(t *testing.T) {
			s, h := syncStore(t, 2, "es")
			if _, err := s.syncCatalog(t.Context()); err != nil {
				t.Fatal(err)
			}
			mutate(t, s)

			r := restarted(s, h)
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			go r.RunCatalogSync(ctx, time.Hour)
			waitFor(t, func() bool { return h.manifestRequests() >= 2 })
		})
	}
}

func TestRunCatalogSync_NeverSyncedSyncsAtBoot(t *testing.T) {
	s, h := syncStore(t, 2, "es")
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); s.RunCatalogSync(ctx, time.Hour) }()
	defer func() { cancel(); <-done }()
	waitFor(t, func() bool { return h.manifestRequests() >= 1 })
}

func TestSyncCatalog_FailedPassIsPersisted(t *testing.T) {
	s, h := syncStore(t, 2)
	h.setFailing(true)
	if _, err := s.syncCatalog(t.Context()); err == nil {
		t.Fatal("want an error")
	}
	r := restarted(s, h)
	if err := r.loadSyncState(); err != nil {
		t.Fatal(err)
	}
	st, _ := r.CacheStatus()
	if st.LastAttemptAt == nil || st.LastSyncedAt != nil || st.LastFailure == nil || *st.LastFailure != "unreachable" {
		t.Errorf("status after restart = %+v, want the failed attempt and no clean pass", st)
	}
}
