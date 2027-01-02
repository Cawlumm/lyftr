package controllers

import "testing"

// A server for phones has little memory, and each export holds an index of the account.
func TestAServerForPhonesMakesTwoExportsAtOnce(t *testing.T) {
	h := NewPhones(nil, nil, nil)
	for uid := int64(1); uid <= 2; uid++ {
		if _, ok := h.exports.begin(uid); !ok {
			t.Fatal("refused", uid)
		}
	}
	if _, ok := h.exports.begin(3); ok {
		t.Fatal("a third at once")
	}
}
