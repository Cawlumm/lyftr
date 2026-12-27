package phonesync_test

import (
	"bytes"
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf16"

	"github.com/Cawlumm/lyftr-backend/phonesync"
	"github.com/Cawlumm/lyftr-backend/sharedcases"
)

// The rules the phones hold to, said once more in Go so that the cases both sides run are checked by
// something other than the app. The server itself has none of this.

type document = map[string]any

// ordered is the document as the app writes it: keys in order, nothing between them.
func ordered(d document) string {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(d)
	return strings.TrimSpace(b.String())
}

func stands(a, b document) bool {
	if x, y := a["edited_at"].(string), b["edited_at"].(string); x != y {
		return x > y
	}
	// JavaScript compares text by its 16-bit units.
	return slices.Compare(utf16.Encode([]rune(ordered(a))), utf16.Encode([]rune(ordered(b)))) > 0
}

// single names what may exist once, "" for everything else.
func single(d document) string {
	switch {
	case d["deleted_at"] != nil:
		return ""
	case d["kind"] == "weight", d["kind"] == "week_number":
		return d["kind"].(string) + " " + d["day"].(string)
	case d["kind"] == "settings":
		return "settings"
	}
	return ""
}

// unsound is a document that cannot be counted with, which a phone passes over.
func unsound(d document) bool {
	if d["deleted_at"] != nil || (d["kind"] != "week_number" && d["kind"] != "pause") {
		return false
	}
	day, _ := d["day"].(string)
	from, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return true
	}
	body := d["body"].(document)
	if d["kind"] == "week_number" {
		n, ok := body["days"].(float64)
		return !ok || from.Weekday() != time.Monday || n != float64(int(n)) || n < 1 || n > 7
	}
	if body["to"] == nil {
		return false
	}
	to, _ := body["to"].(string)
	last, err := time.Parse(time.DateOnly, to)
	return err != nil || last.Before(from)
}

func TestSharedCases_syncMerge(t *testing.T) {
	type input struct {
		Held []document `json:"held"`
		Came []document `json:"came"`
		// The phone has not been in step with the account before, and what it holds is its own.
		Joining bool `json:"joining"`
	}
	sharedcases.Run(t, "syncMerge", func(t *testing.T, in input) []document {
		held := map[string]document{}
		chosenHere := map[any]bool{}
		for _, d := range in.Held {
			held[d["uid"].(string)] = d
			chosenHere[d["uid"]] = in.Joining && d["kind"] == "settings"
		}
		for _, d := range in.Came {
			uid := d["uid"].(string)
			if unsound(d) {
				continue
			}
			if was := held[uid]; was != nil && !stands(d, was) {
				continue
			}
			held[uid] = d
			for _, other := range held {
				if other["uid"] == uid || single(d) == "" || single(d) != single(other) {
					continue
				}
				loser := other
				if stands(other, d) && !chosenHere[other["uid"]] {
					loser = d
				}
				at, err := time.Parse(time.RFC3339, loser["edited_at"].(string))
				if err != nil {
					t.Fatal(err)
				}
				mark := at.Add(time.Millisecond).Format("2006-01-02T15:04:05.000Z")
				held[loser["uid"].(string)] = document{"uid": loser["uid"], "kind": loser["kind"], "day": nil, "at": nil,
					"edited_at": mark, "deleted_at": mark, "body": nil}
				break
			}
		}
		out := []document{}
		for _, d := range held {
			out = append(out, d)
		}
		slices.SortFunc(out, func(a, b document) int { return strings.Compare(a["uid"].(string), b["uid"].(string)) })
		return out
	})
}

// The phones of the cases against the real server.
func TestSharedCases_syncPhones(t *testing.T) {
	type step struct {
		Do    string `json:"do"`
		Phone int    `json:"phone"`
		UID   string `json:"uid"`
		At    string `json:"at"`
		Body  string `json:"body"`
	}
	type input struct {
		Phones int    `json:"phones"`
		Steps  []step `json:"steps"`
	}
	sharedcases.Run(t, "syncPhones", func(t *testing.T, in input) map[string]document {
		st := newMemory()
		var saved *memoryLog
		var ph []*phone
		for range in.Phones {
			ph = append(ph, newPhone(t, phonesync.NewServer(st)))
		}
		for _, s := range in.Steps {
			p := ph[s.Phone]
			switch s.Do {
			case "edit", "remove":
				d := doc{UID: s.UID, Edited: s.At, Body: s.Body}
				if s.Do == "remove" {
					d.Deleted, d.Body = &d.Edited, nil
				}
				b, _ := json.Marshal(d)
				p.take(string(b), true)
			case "visit":
				p.visit(false)
			case "lost":
				p.visit(true)
			case "tidy":
				if err := phonesync.NewServer(st).Tidy(context.Background(), 1); err != nil {
					t.Fatal(err)
				}
			case "save":
				saved = nil
				if l := st.logs[1]; l != nil {
					c := *l
					c.parcels = slices.Clone(l.parcels)
					saved = &c
				}
			case "restore":
				delete(st.logs, 1)
				if saved != nil {
					st.logs[1] = saved
				}
			default:
				t.Fatal(s.Do)
			}
		}
		out := map[string]document{}
		for _, p := range ph[1:] {
			same(t, ph[0], p)
		}
		for uid, d := range ph[0].docs {
			got := parse(d)
			out[uid] = document{"edited_at": got.Edited, "body": got.Body}
		}
		return out
	})
}
