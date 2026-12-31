package phonesync

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"testing"
)

// A parcel as a server stored it with word list 1. If this fails, words.txt or the format changed and
// what phones have already sent can no longer be read: put it back, and add a list with a new number.
const storedParcel = "0182172406498669e6c9a646bac6c986a9ba2629a6a6ba9689a6c6ba4669a62906c9e6a99689868684d65aa5e427237a9bb020c9068509ca429d92a2521ceb746201010000ffff"

func TestExpand_readsWhatIsAlreadyStored(t *testing.T) {
	doc := json.RawMessage(`{"uid":"0b1f7c52-3c1e-4d55-9a53-2f5d0c7e9a11","kind":"settings","day":null,"doc":{"weight_unit":"kg","food_hidden":true,"less_motion":false}}`)
	body, err := hex.DecodeString(storedParcel)
	if err != nil {
		t.Fatal(err)
	}
	want := list([]json.RawMessage{doc})
	var got bytes.Buffer
	if err := expand(&got, Parcel{Docs: 1, Size: len(want), Body: body}); err != nil {
		t.Fatalf("a stored parcel is unreadable: %v", err)
	}
	if !bytes.Equal(got.Bytes(), want) {
		t.Errorf("a stored parcel reads as %s", got.String())
	}
}
