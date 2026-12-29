package routes

import (
	"fmt"
	"strings"
	"testing"
)

func TestAVisitHasSoManyDocuments(t *testing.T) {
	a := newSyncAPI(t, nil)
	token, _ := a.register("a@example.com")
	docs := func(n int, body string) []any {
		out := make([]any, n)
		for i := range out {
			out[i] = syncDoc(fmt.Sprintf("u%d", i), body)
		}
		return out
	}
	// The app's largest lot: 2000 documents in 800 KB (packages/shared/src/phone/sync.ts).
	if code, body := a.do("POST", "/api/v1/sync", token, pushOf("first", docs(2000, strings.Repeat("x", 290))...)); code != 200 {
		t.Fatal(code, body)
	}
	many := make([]any, 10001)
	for i := range many {
		many[i] = map[string]any{"uid": fmt.Sprint("v", i), "edited_at": "2026-01-02T03:04:05.000Z"}
	}
	if code, body := a.do("POST", "/api/v1/sync", token, pushOf("too-many", many...)); code != 400 {
		t.Fatal(code, body["code"])
	}
}
