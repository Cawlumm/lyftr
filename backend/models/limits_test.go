package models

import (
	"fmt"
	"reflect"
	"testing"
)

func TestSetLimitConstantsMatchTheValidateTags(t *testing.T) {
	typ := reflect.TypeOf(CreateSetReq{})
	for field, limit := range map[string]int{"Duration": MaxSetDurationSeconds, "Distance": MaxSetDistanceMeters, "RPE": MaxRPE} {
		f, _ := typ.FieldByName(field)
		if want := fmt.Sprintf("gte=0,lte=%d", limit); f.Tag.Get("validate") != want {
			t.Errorf("%s tag = %q, want %q", field, f.Tag.Get("validate"), want)
		}
	}
}

func TestLbsPerKgIsTheAppsFactor(t *testing.T) {
	if LbsPerKg != 2.20462 {
		t.Errorf("LbsPerKg = %v; packages/shared/src/utils/weight.ts uses 2.20462", LbsPerKg)
	}
}
