package oedb

import (
	"encoding/json"
	"testing"
)

func TestExercise_Description(t *testing.T) {
	e := Exercise{Translation: Translation{Instructions: []string{"One.", " ", "Two."}}}
	if got := e.Description(); got != "1. One.\n2. Two." {
		t.Errorf("Description() = %q", got)
	}
}

func TestExercise_ImageURL(t *testing.T) {
	const base = "https://mirror.test/oedb/v1"
	cases := []struct {
		name, url, base, want string
	}{
		{"absolute is kept", "https://cawlumm.github.io/open-exercise-db/v1/images/i.jpg", base, "https://cawlumm.github.io/open-exercise-db/v1/images/i.jpg"},
		{"absolute http is kept", "http://localhost:8090/v1/images/i.jpg", base, "http://localhost:8090/v1/images/i.jpg"},
		{"relative resolves against the base", "images/i.jpg", base, "https://mirror.test/oedb/v1/images/i.jpg"},
		{"relative with trailing slash base", "images/i.jpg", base + "/", "https://mirror.test/oedb/v1/images/i.jpg"},
		{"root-relative resolves against the origin", "/v1/images/i.jpg", base, "https://mirror.test/v1/images/i.jpg"},
		{"empty stays empty", "", base, ""},
	}
	for _, tc := range cases {
		e := Exercise{Images: []Image{{URL: tc.url}}}
		if got := e.ImageURL(tc.base); got != tc.want {
			t.Errorf("%s: ImageURL = %q, want %q", tc.name, got, tc.want)
		}
	}
	if got := (Exercise{}).ImageURL(base); got != "" {
		t.Errorf("no images: ImageURL = %q, want empty", got)
	}
}

func TestTranslation_DecodesServedLocalesAndMachineFlags(t *testing.T) {
	var e Exercise
	body := `{"id":"u","translation":{"name":"Sentadilla","name_locale":"es","name_machine_origin":true,
		"instructions":["x"],"instructions_locale":"en","instructions_machine_origin":false}}`
	if err := json.Unmarshal([]byte(body), &e); err != nil {
		t.Fatal(err)
	}
	tr := e.Translation
	if tr.NameLocale != "es" || !tr.NameMachineOrigin || tr.InstructionsLocale != "en" || tr.InstructionsMachineOrigin {
		t.Errorf("decoded %+v", tr)
	}
}
