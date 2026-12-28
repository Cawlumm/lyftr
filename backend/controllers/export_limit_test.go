package controllers

import "testing"

func TestExportsAreCounted(t *testing.T) {
	e := exports{most: maxExports}
	done, ok := e.begin(1)
	if !ok {
		t.Fatal("the first was refused")
	}
	if _, ok := e.begin(1); ok {
		t.Fatal("two at once for one account")
	}
	for uid := int64(2); uid <= maxExports; uid++ {
		if _, ok := e.begin(uid); !ok {
			t.Fatal("refused", uid)
		}
	}
	if _, ok := e.begin(99); ok {
		t.Fatal("more than maxExports at once")
	}
	done()
	if _, ok := e.begin(1); !ok {
		t.Fatal("refused after the first was done")
	}
}
