package stores

// What a set of an exercise asks for when nobody chose, on the server and on the phone.

import "testing"

func TestSharedCases_defaultTrackingType(t *testing.T) {
	type input struct {
		Category string `json:"category"`
		Slug     string `json:"slug"`
	}
	runSharedCases(t, "defaultTrackingType", func(_ *testing.T, in input) string {
		return DefaultTrackingType(in.Category, in.Slug)
	})
}
