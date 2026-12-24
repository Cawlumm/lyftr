package stores

// The store rules' half of the cases the server and the phone must both answer alike; the runner is
// backend/sharedcases. Run them with: go test ./stores -run TestSharedCases -count=1

import (
	"testing"

	"github.com/Cawlumm/lyftr-backend/sharedcases"
)

func runSharedCases[I, A any](t *testing.T, rule string, answer func(t *testing.T, input I) A) {
	t.Helper()
	sharedcases.Run(t, rule, answer)
}

func TestSharedCases_progressedTarget(t *testing.T) {
	type target struct {
		Weight float64 `json:"weight"`
		Reps   int     `json:"reps"`
	}
	type input struct {
		Current target `json:"current"`
		Logged  target `json:"logged"`
	}
	type answer struct {
		Weight   float64 `json:"weight"`
		Reps     int     `json:"reps"`
		Improved bool    `json:"improved"`
	}
	runSharedCases(t, "progressedTarget", func(_ *testing.T, in input) answer {
		w, r, improved := progressedTarget(in.Current.Weight, in.Current.Reps, in.Logged.Weight, in.Logged.Reps)
		return answer{w, r, improved}
	})
}
