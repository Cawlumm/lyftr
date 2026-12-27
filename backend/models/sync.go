package models

import "encoding/json"

// SyncRequest is one visit of a phone to its account (package phonesync, docs/guides/sync.md).
type SyncRequest struct {
	Epoch string            `json:"epoch" validate:"max=64"`
	After int64             `json:"after" validate:"gte=0"`
	Push  string            `json:"push" validate:"max=64"`
	Docs  []json.RawMessage `json:"docs"`
}
