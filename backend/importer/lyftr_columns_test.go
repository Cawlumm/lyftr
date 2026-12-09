package importer

import (
	"fmt"
	"strings"
	"testing"
)

const lyftrHead = "Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps,Distance (meters),Seconds,Notes,Workout Notes,RPE,Superset,Tracking Type,Duration (s)\n"

func TestParseReadsSupersetTrackingTypeAndExactDuration(t *testing.T) {
	f, err := Parse([]byte(lyftrHead +
		"2026-03-01 18:30:00,Push,1m,Bench,1,60,5,0,0,,,8,1,weight_reps,45\n" +
		"2026-03-01 18:30:00,Push,1m,Row,1,40,12,0,0,,,,1,Reps,45\n" +
		"2026-03-01 18:30:00,Push,1m,Hold,1,0,0,0,60,,,,,time,45\n"))
	if err != nil {
		t.Fatal(err)
	}
	w := f.Workouts[0]
	if w.Duration != 45 {
		t.Errorf("duration = %d, want the exact 45 not the rounded 60", w.Duration)
	}
	var got []string
	for _, e := range w.Exercises {
		got = append(got, fmt.Sprintf("%s/%d/%s", e.Name, e.Superset, e.TrackingType))
	}
	if want := "Bench/1/weight_reps Row/1/reps Hold/0/time"; strings.Join(got, " ") != want {
		t.Errorf("exercises = %q, want %q", got, want)
	}
}

func TestParseOlderExportWithoutTheNewColumnsIsRead(t *testing.T) {
	f, err := Parse([]byte("Date,Workout Name,Duration,Exercise Name,Set Order,Weight (lb),Reps,Distance (meters),Seconds,Notes,Workout Notes,RPE\n" +
		"2026-03-01 18:30:00,Push,1h 5m,Bench,1,135,5,0,0,n,wn,8\n" +
		"2026-03-01 18:30:00,Push,1h 5m,Bench,W,45,10,0,0,n,wn,\n"))
	if err != nil {
		t.Fatal(err)
	}
	w := f.Workouts[0]
	if w.Duration != 3900 || len(w.Exercises) != 1 || w.Exercises[0].Superset != 0 || w.Exercises[0].TrackingType != "" ||
		len(w.Exercises[0].Sets) != 2 || !w.Exercises[0].Sets[1].Warmup || w.Notes != "wn" {
		t.Errorf("workout = %+v", w)
	}
}

func TestParseUnreadableExactDurationFallsBackToTheRoundedOne(t *testing.T) {
	f, err := Parse([]byte(lyftrHead + "2026-03-01 18:30:00,Push,2m,Bench,1,60,5,0,0,,,,,,soon\n"))
	if err != nil {
		t.Fatal(err)
	}
	if f.Workouts[0].Duration != 120 {
		t.Errorf("duration = %d", f.Workouts[0].Duration)
	}
}

func TestParseKeepsAnExerciseWithNoSetsAndAWorkoutWithNoExercises(t *testing.T) {
	f, err := Parse([]byte(lyftrHead +
		"2026-03-01 18:30:00,Push,1m,Bench,,,,,,note,,,,weight_reps,45\n" +
		"2026-03-02 18:30:00,Rest,0m,,,,,,,,w note,,,,20\n"))
	if err != nil {
		t.Fatal(err)
	}
	if len(f.Workouts) != 2 {
		t.Fatalf("workouts = %d", len(f.Workouts))
	}
	push, rest := f.Workouts[0], f.Workouts[1]
	if len(push.Exercises) != 1 || push.Exercises[0].Name != "Bench" || len(push.Exercises[0].Sets) != 0 || push.Exercises[0].Notes != "note" {
		t.Errorf("push = %+v", push)
	}
	if rest.Title != "Rest" || len(rest.Exercises) != 0 || rest.Duration != 20 || rest.Notes != "w note" {
		t.Errorf("rest = %+v", rest)
	}
}

func TestParseUndoesTheFormulaGuardExactlyOnce(t *testing.T) {
	for in, want := range map[string]string{
		"'=SUM(1)":  "=SUM(1)",
		"'+1":       "+1",
		"'-x":       "-x",
		"'@a":       "@a",
		"''=x":      "'=x",
		"'quoted":   "'quoted",
		"'":         "'",
		"=notguard": "=notguard",
		"plain":     "plain",
	} {
		if got := UnescapeText(in); got != want {
			t.Errorf("UnescapeText(%q) = %q, want %q", in, got, want)
		}
	}
	f, err := Parse([]byte(lyftrHead + "2026-03-01 18:30:00,'=Title,1m,'@Lift,1,60,5,0,0,'+n,'-w,,,,\n"))
	if err != nil {
		t.Fatal(err)
	}
	w := f.Workouts[0]
	if w.Title != "=Title" || w.Notes != "-w" || w.Exercises[0].Name != "@Lift" || w.Exercises[0].Notes != "+n" {
		t.Errorf("workout = %+v", w)
	}
}

func TestParseLeavesApostrophesAloneInTheOtherLayout(t *testing.T) {
	f, err := Parse([]byte("title,start_time,exercise_title,exercise_notes,set_index,set_type,weight_kg,reps\n" +
		"'=Upper,2026-03-01 18:30,'+Bench,,1,normal,60,8\n"))
	if err != nil {
		t.Fatal(err)
	}
	if w := f.Workouts[0]; w.Title != "'=Upper" || w.Exercises[0].Name != "'+Bench" {
		t.Errorf("workout = %+v", w)
	}
}
