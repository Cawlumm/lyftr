package stores

import (
	"encoding/json"
	"testing"
)

// The days a workout stood for survive an export and a restore on a server with other ids, by uid and,
// for a file without them, by the numbers the file itself uses.
func TestCoveredDaysSurviveExportAndRestore(t *testing.T) {
	src := testDB(t)
	uid := seedExportAccount(t, src, "a@x.com", "A", "kg", 0)
	var pid, first int64
	if err := src.QueryRow(`SELECT p.id, d.id FROM programs p JOIN program_days d ON d.program_id = p.id LIMIT 1`).Scan(&pid, &first); err != nil {
		t.Fatal(err)
	}
	second := mustExec(t, src, `INSERT INTO program_days (program_id, order_index, is_rest_day, name, uid) VALUES (?, 1, 0, 'Second', 'day-two')`, pid)
	mustExec(t, src, `UPDATE workouts SET program_id = ?, program_day_id = ?, covered_day_ids = ?`, pid, second, writeCovered([]int64{first, second}))
	file := exportBytes(t, src, uid)

	for name, f := range map[string][]byte{
		"by uid":    file,
		"by number": withoutKeys(t, file, "uid", "program_uid", "program_day_uid", "covered_day_uids", "made_by"),
	} {
		t.Run(name, func(t *testing.T) {
			dst := testDB(t)
			loadedCatalogue(t, dst)
			mustExec(t, dst, `INSERT INTO exercises (name) VALUES ('Another')`)
			other := restoreUser(t, dst, "other@x.com")
			own := mustExec(t, dst, `INSERT INTO programs (user_id, name) VALUES (?, 'Theirs')`, other)
			mustExec(t, dst, `INSERT INTO program_days (program_id, order_index, is_rest_day, name) VALUES (?, 0, 0, 'Theirs')`, own)
			to := restoreUser(t, dst, "b@x.com")
			restore(t, dst, to, f)
			var raw string
			if err := dst.QueryRow(`SELECT covered_day_ids FROM workouts WHERE user_id = ? AND covered_day_ids <> ''`, to).Scan(&raw); err != nil {
				t.Fatal(err)
			}
			var ids, want []int64
			if err := json.Unmarshal([]byte(raw), &ids); err != nil {
				t.Fatal(err)
			}
			rows, err := dst.Query(`SELECT d.id FROM program_days d JOIN programs p ON p.id = d.program_id WHERE p.user_id = ? ORDER BY d.order_index`, to)
			if err != nil {
				t.Fatal(err)
			}
			defer rows.Close()
			for rows.Next() {
				var id int64
				if err := rows.Scan(&id); err != nil {
					t.Fatal(err)
				}
				want = append(want, id)
			}
			if len(ids) != 2 || len(want) != 2 || ids[0] != want[0] || ids[1] != want[1] || ids[0] == first {
				t.Errorf("covered = %v, days = %v, on the source %d %d", ids, want, first, second)
			}
		})
	}
}

// A day of somebody else's program, a rest day and one named twice are left out, never refused.
func TestCoveredDaysKeepOnlyTheProgramsOwn(t *testing.T) {
	conn := testDB(t)
	me, other := restoreUser(t, conn, "me@x.com"), restoreUser(t, conn, "other@x.com")
	day := func(user int64, rest bool) (int64, int64) {
		p := mustExec(t, conn, `INSERT INTO programs (user_id, name) VALUES (?, 'P')`, user)
		return p, mustExec(t, conn, `INSERT INTO program_days (program_id, order_index, is_rest_day, name) VALUES (?, 0, ?, 'D')`, p, rest)
	}
	pid, mine := day(me, false)
	rest := mustExec(t, conn, `INSERT INTO program_days (program_id, order_index, is_rest_day, name) VALUES (?, 1, 1, 'R')`, pid)
	_, theirs := day(other, false)
	tx, err := conn.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	got, err := coveredDays(tx, me, &pid, &mine, []int64{theirs, rest, mine, mine, 999})
	if err != nil || got != writeCovered([]int64{mine}) {
		t.Errorf("kept %q, %v", got, err)
	}
	if got, _ := coveredDays(tx, me, &pid, nil, []int64{mine}); got != "" {
		t.Errorf("a workout without a day stands for %q", got)
	}
}
