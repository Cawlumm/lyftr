package stores

import (
	"database/sql"
	"encoding/json"
	"slices"
)

// A workout of a changed week can stand for several days of its program. Every one of them is kept
// with it, its own the last, and counts in the round as done just before it (program_round.go,
// program_rounds.go). The due day still follows the workout's own day.

// coveredDays is what is stored of the days a request names. As for the workout's own day, one that is
// unknown, a rest day or of another program is left out and never refused.
func coveredDays(tx *sql.Tx, uid int64, programID, dayID *int64, asked []int64) (string, error) {
	if programID == nil || dayID == nil || len(asked) == 0 {
		return "", nil
	}
	rows, err := tx.Query(`SELECT pd.id FROM program_days pd JOIN programs p ON p.id = pd.program_id AND p.user_id = ?
		WHERE pd.program_id = ? AND pd.is_rest_day = 0`, uid, *programID)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	known := map[int64]bool{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return "", err
		}
		known[id] = true
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	var kept []int64
	for _, id := range asked {
		if known[id] {
			kept = append(kept, id)
			known[id] = false // named twice
		}
	}
	return writeCovered(kept), nil
}

func writeCovered(ids []int64) string {
	if len(ids) == 0 {
		return ""
	}
	raw, _ := json.Marshal(ids)
	return string(raw)
}

func readCovered(raw string) []int64 {
	var ids []int64
	if raw != "" {
		_ = json.Unmarshal([]byte(raw), &ids)
	}
	return ids
}

// alsoDone is the other days a workout stood for, newest first.
func alsoDone(own *int64, covered []int64) []int64 {
	var out []int64
	for _, id := range slices.Backward(covered) {
		if own == nil || id != *own {
			out = append(out, id)
		}
	}
	return out
}
