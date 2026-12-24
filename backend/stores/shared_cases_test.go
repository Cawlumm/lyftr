package stores

// The Go half of the cases the server and the phone must both answer alike; the Jest half is
// packages/shared/src/phone/cases/runner.ts. One JSON file a rule. When a rule is carried over,
// its answers can be written once from Go:
//
//	go test ./stores -run TestSharedCases -count=1 -write-cases
//
// To check them: go test ./stores -run TestSharedCases -count=1. The JSON lies outside the Go
// module, so without -count=1 a cached pass is reported after an answer changed.

import (
	"bytes"
	"encoding/json"
	"flag"
	"math"
	"os"
	"reflect"
	"testing"
)

var writeCases = flag.Bool("write-cases", false, "write the answers of the shared cases from Go")

type sharedCase struct {
	Name   string          `json:"name"`
	Input  json.RawMessage `json:"input"`
	Answer json.RawMessage `json:"answer"`
}

type sharedCaseFile struct {
	Rule  string       `json:"rule"`
	Cases []sharedCase `json:"cases"`
}

func runSharedCases[I, A any](t *testing.T, rule string, answer func(t *testing.T, input I) A) {
	t.Helper()
	path := "../../packages/shared/src/phone/cases/" + rule + ".json"
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var f sharedCaseFile
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	if f.Rule != rule || len(f.Cases) == 0 {
		t.Fatalf("%s: rule %q with %d cases", path, f.Rule, len(f.Cases))
	}
	for i, c := range f.Cases {
		t.Run(c.Name, func(t *testing.T) {
			var input I
			dec := json.NewDecoder(bytes.NewReader(c.Input))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&input); err != nil {
				t.Fatal(err)
			}
			got, err := json.Marshal(answer(t, input))
			if err != nil {
				t.Fatal(err)
			}
			if *writeCases {
				f.Cases[i].Answer = got
				return
			}
			var have, want any
			if err := json.Unmarshal(got, &have); err != nil {
				t.Fatal(err)
			}
			if err := json.Unmarshal(c.Answer, &want); err != nil {
				t.Fatal(err)
			}
			if !sameAnswer(have, want) {
				t.Errorf("answer = %s, want %s", got, c.Answer)
			}
		})
	}
	if *writeCases {
		out, err := json.MarshalIndent(f, "", "  ")
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, append(out, '\n'), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

// sameAnswer lets numbers differ by the last bits of a float (runner.ts) and nothing else differ.
func sameAnswer(got, want any) bool {
	switch w := want.(type) {
	case float64:
		g, ok := got.(float64)
		return ok && math.Abs(g-w) <= 1e-9
	case []any:
		g, ok := got.([]any)
		if !ok || len(g) != len(w) {
			return false
		}
		for i := range w {
			if !sameAnswer(g[i], w[i]) {
				return false
			}
		}
		return true
	case map[string]any:
		g, ok := got.(map[string]any)
		if !ok || len(g) != len(w) {
			return false
		}
		for k, v := range w {
			if have, found := g[k]; !found || !sameAnswer(have, v) {
				return false
			}
		}
		return true
	default:
		return reflect.DeepEqual(got, want)
	}
}

func TestSharedCases_progressedTarget(t *testing.T) {
	type target struct {
		Weight float64 `json:"weight"`
		Reps   int     `json:"reps"`
	}
	type input struct {
		Current target `json:"current"`
		Logged  target `json:"logged"`
	}
	type answer struct {
		Weight   float64 `json:"weight"`
		Reps     int     `json:"reps"`
		Improved bool    `json:"improved"`
	}
	runSharedCases(t, "progressedTarget", func(_ *testing.T, in input) answer {
		w, r, improved := progressedTarget(in.Current.Weight, in.Current.Reps, in.Logged.Weight, in.Logged.Reps)
		return answer{w, r, improved}
	})
}
