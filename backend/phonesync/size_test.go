package phonesync

import (
	"errors"
	"fmt"
	"strings"
	"testing"
)

// A document that is too large is said to be so from its size: reading its every key first would cost
// many times its size in memory.
func TestATooLargeDocumentIsNotTakenApart(t *testing.T) {
	var b strings.Builder
	b.WriteString(`{"uid":"big","edited_at":"2026-01-02T03:04:05.000Z"`)
	for i := 0; b.Len() <= maxDocument; i++ {
		fmt.Fprintf(&b, `,"k%d":0`, i)
	}
	b.WriteString("}")
	s, d := NewServer(nil), []byte(b.String())
	var refused *DocumentError
	if err := s.check(d); !errors.As(err, &refused) || refused.Fault != TooLarge || refused.UID != "big" {
		t.Fatal(err)
	}
	if n := testing.AllocsPerRun(3, func() { _ = s.check(d) }); n > 100 {
		t.Errorf("%.0f allocations", n)
	}
}
