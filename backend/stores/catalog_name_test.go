package stores

import "testing"

// A translated name comes with the English one, which the app reads what a lift is drawn as from.
func TestCatalogName_OnlyBesideATranslation(t *testing.T) {
	s := NewExerciseStore(testDB(t))
	base := materialize(t, s, "en", englishSquat())
	materialize(t, s, "es", spanishSquat())

	es, err := s.Get(base[0].ID, "es", 0)
	if err != nil {
		t.Fatal(err)
	}
	if es.CatalogName != base[0].Name || es.Name == base[0].Name {
		t.Errorf("es = name %q, catalog_name %q, want the English %q beside a translation", es.Name, es.CatalogName, base[0].Name)
	}
	en, err := s.Get(base[0].ID, "en", 0)
	if err != nil {
		t.Fatal(err)
	}
	if en.CatalogName != "" {
		t.Errorf("en catalog_name = %q, want empty", en.CatalogName)
	}
}
