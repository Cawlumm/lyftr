// Package sharedcases is the Go half of the cases the server and the phone must both answer alike;
// the Jest half is packages/shared/src/phone/cases/runner.ts. One JSON file a rule, run from the
// tests of backend/stores and backend/controllers. Only tests import it. When a rule is carried
// over, its answers can be written once from Go:
//
//	go test ./stores ./controllers ./phonesync -run SharedCases -count=1 -write-cases
//
// To check them: the same without -write-cases. The JSON lies outside the Go module, so without
// -count=1 a cached pass is reported after an answer changed.
package sharedcases

import (
	"bytes"
	"encoding/json"
	"flag"
	"math"
	"os"
	"reflect"
	"testing"
)

// Write is -write-cases: put Go's answers in the files instead of checking them.
var Write = flag.Bool("write-cases", false, "write the answers of the shared cases from Go")

type sharedCase struct {
	Name   string          `json:"name"`
	Input  json.RawMessage `json:"input"`
	Answer json.RawMessage `json:"answer"`
}

type sharedCaseFile struct {
	Rule  string       `json:"rule"`
	Cases []sharedCase `json:"cases"`
}

// Run answers every case of a rule's file and fails where Go says otherwise. It is called from a
// test one folder under backend, which is where the path starts.
func Run[I, A any](t *testing.T, rule string, answer func(t *testing.T, input I) A) {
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
			if *Write {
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
	if *Write {
		out, err := json.Marshal(f)
		if err != nil {
			t.Fatal(err)
		}
		var b bytes.Buffer
		layOut(&b, out, "")
		b.WriteByte('\n')
		if err := os.WriteFile(path, b.Bytes(), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

// lineWidth is how long a list or object may be and still be written on one line.
const lineWidth = 200

// layOut writes compact JSON with the short values left whole: a fifth of the size of one value a
// line, and still a diff a person can read.
func layOut(b *bytes.Buffer, raw []byte, indent string) {
	if len(raw) <= lineWidth || (raw[0] != '{' && raw[0] != '[') {
		b.Write(raw)
		return
	}
	b.WriteByte(raw[0])
	inner := indent + " "
	depth, from, quoted := 0, 1, false
	for i := 1; i < len(raw); i++ {
		switch c := raw[i]; {
		case quoted:
			if c == '\\' {
				i++
			} else if c == '"' {
				quoted = false
			}
		case c == '"':
			quoted = true
		case c == '{' || c == '[':
			depth++
		case depth > 0 && (c == '}' || c == ']'):
			depth--
		case depth == 0 && (c == ',' || i == len(raw)-1):
			b.WriteString("\n" + inner)
			item := raw[from:i]
			// An object's member is its key, then a value that may need lines of its own.
			if raw[0] == '{' {
				colon := bytes.Index(item, []byte(`":`)) + 2
				b.Write(item[:colon])
				item = item[colon:]
			}
			layOut(b, item, inner)
			if c == ',' {
				b.WriteByte(',')
			}
			from = i + 1
		}
	}
	b.WriteString("\n" + indent)
	b.WriteByte(raw[len(raw)-1])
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
