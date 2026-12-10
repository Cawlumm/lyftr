package importer

import (
	"fmt"
	"runtime"
	"strings"
	"testing"
	"time"
)

const setRowsHead = "Date,Workout Name,Duration,Exercise Name,Set Order,Weight (kg),Reps\n"

func TestHostileFilesFailFastWithBoundedMemory(t *testing.T) {
	var wide strings.Builder
	wide.WriteString(setRowsHead)
	wide.WriteString(strings.Repeat(",", 20<<20-len(setRowsHead)))
	var long strings.Builder
	long.WriteString(setRowsHead)
	long.WriteString("2026-01-01 10:00:00,W,,Squat,1,5,5,")
	long.WriteString(strings.Repeat("x", 1<<20))
	var cols strings.Builder
	cols.WriteString(strings.Repeat("c,", 5000) + "\n")
	var names strings.Builder
	names.WriteString(setRowsHead)
	for i := 0; i <= maxExerciseNames; i++ {
		fmt.Fprintf(&names, "2026-01-01 10:00:00,W,,Exercise %d,1,5,5\n", i)
	}
	var days strings.Builder
	days.WriteString(setRowsHead)
	for i := 0; i <= maxWorkouts; i++ {
		fmt.Fprintf(&days, "2026-01-01 10:00:%02d,W%d,,Squat,1,5,5\n", i%60, i)
	}

	for name, data := range map[string]string{
		"a row of commas": wide.String(), "a 1 MB line": long.String(), "5000 columns": cols.String(),
		"too many exercises": names.String(), "too many workouts": days.String(),
	} {
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		start := time.Now()
		_, err := Parse([]byte(data))
		runtime.ReadMemStats(&after)
		if err != ErrTooComplex {
			t.Errorf("%s: err = %v, want ErrTooComplex", name, err)
		}
		if d := time.Since(start); d > 2*time.Second {
			t.Errorf("%s: took %v", name, d)
		}
		if alloc := after.TotalAlloc - before.TotalAlloc; alloc > 100<<20 {
			t.Errorf("%s: allocated %d MB", name, alloc>>20)
		}
	}
}

func TestSlashDateOrder(t *testing.T) {
	row := func(d string) string { return d + ",W,,Squat,1,5,5\n" }
	for _, tc := range []struct {
		name, body, order, want string
		needs                   bool
		err                     error
	}{
		{"day over 12 means day first", row("13/02/2026 10:00") + row("01/03/2026 10:00"), "", "2026-03-01", false, nil},
		{"second over 12 means month first", row("02/13/2026 10:00") + row("03/01/2026 10:00"), "dmy", "2026-03-01", false, nil},
		{"ambiguous without an order asks", row("03/04/2026 10:00"), "", "2026-03-04", true, nil},
		{"ambiguous with dmy", row("03/04/2026 10:00"), "dmy", "2026-04-03", false, nil},
		{"ambiguous with mdy", row("03/04/2026 10:00"), "mdy", "2026-03-04", false, nil},
		{"both orders in one file", row("13/02/2026 10:00") + row("02/13/2026 10:00"), "", "", false, ErrDateOrderConflict},
		{"iso dates never ask", row("2026-04-03 10:00"), "", "2026-04-03", false, nil},
	} {
		f, err := ParseWithOrder([]byte(setRowsHead+tc.body), tc.order)
		if err != tc.err {
			t.Errorf("%s: err = %v", tc.name, err)
			continue
		}
		if err != nil {
			continue
		}
		got := f.Workouts[len(f.Workouts)-1].Wall.Format("2006-01-02")
		if got != tc.want || f.NeedsDateOrder != tc.needs {
			t.Errorf("%s: last workout %s needs %v, want %s needs %v", tc.name, got, f.NeedsDateOrder, tc.want, tc.needs)
		}
	}
}

func TestOneWorkoutWhateverHowItsTimeIsSpelled(t *testing.T) {
	body := setRowsHead + "2026-01-01 10:00,W,,Squat,1,5,5\n2026-01-01 10:00:00,W,,Squat,2,5,5\n"
	f, err := Parse([]byte(body))
	if err != nil || len(f.Workouts) != 1 || f.Workouts[0].SetCount() != 2 {
		t.Fatalf("workouts = %+v, %v", f, err)
	}
}
