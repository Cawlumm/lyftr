package stores

import (
	"reflect"
	"testing"
)

func TestTrainingProgress_weeksAndLifts(t *testing.T) {
	f := newHistFix(t, "barbell")
	// Today is Wed 2024-03-13; its week starts Mon 03-11.
	// Sunday 23:30 UTC at +120 is Monday locally: this week, not the last.
	f.workout(day(2024, 3, 10, 23).Add(30*60e9), 120, []hset{{100, 5, false}, {200, 5, true}, {50, 0, false}})
	f.workout(day(2024, 3, 5, 12), 0, []hset{{90, 3, false}})
	f.workout(day(2024, 1, 2, 12), 0, []hset{{70, 1, false}, {40, 20, false}})
	f.workout(day(2024, 1, 3, 12), 0, []hset{{60, 1, false}})
	f.workout(day(2022, 1, 3, 12), 0, []hset{{500, 1, false}})

	p, err := f.s.TrainingProgress(f.uid, "2024-03-13", "")
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Weeks) != 52 || p.Weeks[51].Start != "2024-03-11" || p.Weeks[0].Start != "2023-03-20" {
		t.Fatalf("weeks %d %s %s", len(p.Weeks), p.Weeks[0].Start, p.Weeks[len(p.Weeks)-1].Start)
	}
	now := p.Weeks[51]
	if now.Workouts != 1 || now.Sets != 1 || now.VolumeLbs != 500 || now.Muscles["chest"] != 1 {
		t.Fatalf("this week %+v", now)
	}
	old := p.Weeks[41]
	if old.Start != "2024-01-01" || old.Workouts != 2 || old.Sets != 3 || old.VolumeLbs != 930 {
		t.Fatalf("january %+v", old)
	}
	if len(p.Lifts4) != 1 || p.Lifts4[0].Workouts != 2 || p.Lifts4[0].Start != round2(epley(90, 3)) || p.Lifts4[0].Now != round2(epley(100, 5)) || p.Lifts4[0].Name == "" {
		t.Fatalf("4 weeks %+v", p.Lifts4)
	}
	// A year has one point per week, its best: 70 beats the later 60, and 40x20 is past what is estimated from.
	want := []LiftPoint{{"2024-01-02", 70}, {"2024-03-05", round2(epley(90, 3))}, {"2024-03-11", round2(epley(100, 5))}}
	if !reflect.DeepEqual(p.Lifts52[0].Points, want) || p.Lifts52[0].Workouts != 4 {
		t.Fatalf("year %+v", p.Lifts52[0])
	}
}

func TestTrainingProgress_bodyweightHasNoLift(t *testing.T) {
	f := newHistFix(t, "body only")
	f.workout(day(2024, 3, 12, 12), 0, []hset{{10, 5, false}})
	p, err := f.s.TrainingProgress(f.uid, "2024-03-13", "")
	if err != nil || len(p.Lifts52) != 0 || p.Weeks[51].Sets != 1 {
		t.Fatalf("%+v %v", p.Lifts52, err)
	}
}
