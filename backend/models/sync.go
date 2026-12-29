package models

import (
	"bytes"
	"encoding/json"
	"errors"
	"reflect"
)

// SyncRequest is one visit of a phone to its account (package phonesync, docs/guides/sync.md).
type SyncRequest struct {
	Epoch string   `json:"epoch" validate:"max=64"`
	After int64    `json:"after" validate:"gte=0"`
	Push  string   `json:"push" validate:"max=64"`
	Docs  SyncDocs `json:"docs"`
}

// maxSyncDocs is more than a visit's 900 KB hold of real documents, and five times the 2000 the app
// sends at most (packages/shared/src/phone/sync.ts).
const maxSyncDocs = 10000

// SyncDocs are the documents of a visit. They are read one by one, so that a body of hundreds of
// thousands of tiny ones is given up on before it is all in memory.
type SyncDocs []json.RawMessage

func (d *SyncDocs) UnmarshalJSON(b []byte) error {
	*d = nil
	in := json.NewDecoder(bytes.NewReader(b))
	switch open, err := in.Token(); {
	case err != nil:
		return err
	case open == nil: // null
		return nil
	case open != json.Delim('['):
		// As encoding/json says it of a list, so that the answer stays NOT_A_LIST.
		return &json.UnmarshalTypeError{Value: "value", Type: reflect.TypeFor[[]json.RawMessage](), Field: "docs"}
	}
	for in.More() {
		if len(*d) == maxSyncDocs {
			return errors.New("too many docs")
		}
		var doc json.RawMessage
		if err := in.Decode(&doc); err != nil {
			return err
		}
		*d = append(*d, doc)
	}
	return nil
}
