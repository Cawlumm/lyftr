package stores

// What phone_series_test.go needs from the package's own tests. It is in package stores_test so that
// it can drive the real handlers, which import this package.

import (
	"database/sql"
	"encoding/json"
	"flag"
	"os"
	"testing"
)

// GenCases makes the inputs of the shared cases afresh, with Go's answers.
var GenCases = flag.Bool("gen-cases", false, "make the inputs and answers of the plan cases afresh")

func PhoneTestDB(t *testing.T) *sql.DB { return testDB(t) }

func RunSharedCases[I, A any](t *testing.T, rule string, answer func(t *testing.T, input I) A) {
	t.Helper()
	runSharedCases(t, rule, answer)
}

// NamedCase is a case as a generator has it.
type NamedCase struct {
	Name   string `json:"name"`
	Input  any    `json:"input"`
	Answer any    `json:"answer"`
}

func WriteCaseFile(t *testing.T, rule string, cases []NamedCase) {
	t.Helper()
	out, err := json.MarshalIndent(struct {
		Rule  string      `json:"rule"`
		Cases []NamedCase `json:"cases"`
	}{rule, cases}, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile("../../packages/shared/src/phone/cases/"+rule+".json", append(out, '\n'), 0o644); err != nil {
		t.Fatal(err)
	}
}
