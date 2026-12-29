import type { ActiveSessionExercise, ActiveSessionSet, Exercise } from '../types'
import { fillFromLast, planTarget, type LastTimes } from './lastSets'
import { groupOf, normaliseSupersets } from './supersets'
import { blankSessionSet } from '../stores/workoutSession'

const renumber = (sets: ActiveSessionSet[]) => sets.map((s, i) => ({ ...s, set_number: i + 1 }))

// A set still to do, for another exercise: the targets go along, a weight and whatever was
// filled in for the old one do not, and nothing ties it to the program's set any more.
function moved(s: ActiveSessionSet): ActiveSessionSet {
  const plan = planTarget(s)
  return {
    ...blankSessionSet(s.set_number),
    target_reps: s.target_reps,
    actual_reps: s.target_reps,
    ...(plan.target_duration ? { target_duration: plan.target_duration } : {}),
    ...(plan.target_distance ? { target_distance: plan.target_distance } : {}),
    ...(s.is_warmup ? { is_warmup: true } : {}),
  }
}

// Swaps the sets still to do of one row over to another exercise. Done sets stay with the
// exercise they were done on. In a superset with rounds already behind it, those rounds become a
// group of their own ahead of it, so the partner keeps taking turns with the new exercise.
// `at` is the new exercise's row. Null when nothing is left to swap.
export function swapInSession(
  rows: ActiveSessionExercise[], exIdx: number, exercise: Exercise, last: LastTimes,
): { exercises: ActiveSessionExercise[]; at: number } | null {
  const row = rows[exIdx]
  if (!row) return null
  const open = row.sets.filter((s) => !s.completed)
  if (open.length === 0) return null
  const done = row.sets.filter((s) => s.completed)
  const next: ActiveSessionExercise = {
    exercise_id: exercise.id, exercise, notes: '', sets: renumber(open.map(moved)),
    ...(row.rest_seconds != null && { rest_seconds: row.rest_seconds }),
    ...(row.superset_group != null && { superset_group: row.superset_group }),
  }
  const old = { ...row, sets: renumber(done) }
  const group = groupOf(rows, exIdx)
  let start = exIdx
  let end = exIdx
  let replacement: ActiveSessionExercise[] = done.length ? [old, next] : [next]
  if (done.length && group) {
    start = group.start
    end = group.end
    const members = rows.slice(start, end + 1)
    const rounds = Math.min(...members.map((m) => {
      const first = m.sets.findIndex((s) => !s.completed)
      return first < 0 ? m.sets.length : first
    }))
    const label = Math.max(...rows.map((r) => r.superset_group ?? 0)) + 1
    const head = members.map((m) => ({ ...// A partner's note goes on with its sets still to come; with none it stays where it is.
      (m === row ? old : { ...m, notes: m.sets.length > rounds ? '' : m.notes, sets: m.sets.slice(0, rounds) }), superset_group: label }))
    const tail = members.map((m) => (m === row ? next : { ...m, sets: renumber(m.sets.slice(rounds)) }))
    replacement = [...head, ...tail].filter((m) => m.sets.length > 0)
  }
  const all = [...rows.slice(0, start), ...replacement, ...rows.slice(end + 1)]
  const at = all.findIndex((r) => r.exercise === exercise)
  // Last time's numbers, as a row added to the workout gets them.
  const filled = fillFromLast(all, last)[at]
  return { exercises: normaliseSupersets(all.map((r, i) => (i === at ? { ...r, sets: filled.sets } : r))), at }
}
