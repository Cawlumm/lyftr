package importer

import (
	"strings"
	"testing"
	"time"

	"github.com/Cawlumm/lyftr-backend/models"
)

var guardsNow = time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)

func TestParseSkipsWorkoutsDatedOutOfRange(t *testing.T) {
	file := setRowsHead +
		"1969-12-31 23:59:59,Old,,Squat,1,5,5\n" +
		"1900-01-01 10:00:00,Older,,Squat,1,5,5\n" +
		"2099-01-01 10:00:00,Future,,Squat,1,5,5\n" +
		"2026-12-10 11:00:00,Tomorrow,,Squat,1,5,5\n" +
		"2026-12-10 12:00:00,Edge,,Squat,1,5,5\n" +
		"2026-12-10 12:00:01,PastEdge,,Squat,1,5,5\n" +
		"2026-12-10 13:00:00,TooSoon,,Squat,1,5,5\n" +
		"1970-01-01 00:00:00,Epoch,,Squat,1,5,5\n"
	f, err := ParseWithOrderAt([]byte(file), "", guardsNow)
	if err != nil {
		t.Fatal(err)
	}
	var titles []string
	for _, w := range f.Workouts {
		titles = append(titles, w.Title)
	}
	if strings.Join(titles, ",") != "Tomorrow,Edge,Epoch" {
		t.Errorf("kept %v", titles)
	}
	if len(f.Warnings) != 1 || f.Warnings[0] != (Warning{WarnWorkoutDateOutOfRange, 5, "1969-12-31 23:59:59"}) {
		t.Errorf("warnings = %+v", f.Warnings)
	}
}

func TestParseOfOnlyOutOfRangeDatesIsEmpty(t *testing.T) {
	if _, err := ParseWithOrderAt([]byte(setRowsHead+"2099-01-01 10:00:00,F,,Squat,1,5,5\n"), "", guardsNow); err != ErrEmptyFile {
		t.Errorf("err = %v", err)
	}
}

func TestParseDropsASetValueOverTheModelLimit(t *testing.T) {
	head := "Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps,Distance (meters),Seconds,RPE\n"
	file := head +
		"2026-03-01 10:00:00,W,,Run,1,0,1,1000001,86401,11\n" +
		"2026-03-01 10:00:00,W,,Run,2,0,1,1000000,86400,10\n"
	f, err := ParseWithOrderAt([]byte(file), "", guardsNow)
	if err != nil {
		t.Fatal(err)
	}
	sets := f.Workouts[0].Exercises[0].Sets
	if sets[0].Distance != 0 || sets[0].Seconds != 0 || sets[0].RPE != 0 {
		t.Errorf("over-limit set kept values: %+v", sets[0])
	}
	if sets[1].Distance != models.MaxSetDistanceMeters || sets[1].Seconds != models.MaxSetDurationSeconds || sets[1].RPE != models.MaxRPE {
		t.Errorf("at-limit set changed: %+v", sets[1])
	}
	if len(f.Warnings) != 1 || f.Warnings[0].Code != WarnUnreadableValue || f.Warnings[0].Count != 3 {
		t.Errorf("warnings = %+v", f.Warnings)
	}
}

func TestParseDropsAWorkoutDurationOverTenDays(t *testing.T) {
	f, err := ParseWithOrderAt([]byte("Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps\n2026-03-01 10:00:00,W,999999999s,Squat,1,5,5\n"), "", guardsNow)
	if err != nil {
		t.Fatal(err)
	}
	if f.Workouts[0].Duration != 0 || len(f.Warnings) != 1 || f.Warnings[0].Code != WarnUnreadableValue {
		t.Errorf("duration %d, warnings %+v", f.Workouts[0].Duration, f.Warnings)
	}
}

func TestParseOfAnEmptyOrBlankFileIsEmpty(t *testing.T) {
	for _, in := range []string{"", "  \n\r\n\t", "\xef\xbb\xbf\n"} {
		if _, err := ParseWithOrderAt([]byte(in), "", guardsNow); err != ErrEmptyFile {
			t.Errorf("%q: err = %v", in, err)
		}
	}
}
