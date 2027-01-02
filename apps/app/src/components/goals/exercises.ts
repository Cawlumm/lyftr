// The exercise each move is logged as. Looked for by name first, so a goal chosen twice, or on a
// second phone, finds what is there; made only when there is none.
import { i18n, uuidV4, type Exercise, type Translate } from '@lyftr/shared'
import { PLANS, TIMED, TOP_UP, type Goal, type Move } from '@lyftr/shared/src/pro/goals/plans'
import { client, useSettingsStore } from '../../lib/lyftr'
import { findListed, sameName } from './listed'
import { keep, loadGoals, useGoalStore } from './store'
import { howText } from './words'

// What the catalogue already lists, by its English name.
const CATALOGUE: Partial<Record<Move, string>> = {
  floor_pushup: 'Pushups',
  pullup: 'Pullups',
  row: 'Inverted Row',
  scap_pull: 'Scapular Pull-Up',
}

const muscle = (goal: Goal, move: Move) => (move === 'row' ? 'middle-back' : goal === 'pushups' ? 'chest' : 'lats')

/** Every move a goal may ask for. */
export function movesOf(goal: Goal): Move[] {
  const moves = PLANS[goal].flatMap((s) => [...s.work.map((w) => w.move), ...s.test.flat().map((n) => n.move)])
  // Push-ups also: the low step after the floor work, and knees where nothing is safe to lean on.
  if (goal === 'pushups') moves.push(TOP_UP.move, 'knee_pushup')
  else moves.push('hang')
  return [...new Set(moves)]
}

async function find(goal: Goal, move: Move): Promise<Exercise> {
  const english = CATALOGUE[move]
  if (english) {
    const found = await findListed({ q: english }, (e) => !e.is_custom && sameName(e.catalog_name ?? e.name, english))
    if (found) return found
  }
  const name = i18n.t(`goals.move.${move}`)
  const mine = () => findListed({ q: name, mine: true }, (e) => sameName(e.name, name))
  const held = await mine()
  if (held) return held
  try {
    return await client.exerciseAPI.create({
      name, muscle_group: muscle(goal, move), equipment: 'body-only',
      tracking_type: TIMED.includes(move) ? 'time' : 'reps',
      instructions: [howText(i18n.t as Translate, move, useSettingsStore.getState().settings.weight_unit)],
      client_id: uuidV4(),
    })
  } catch (error) {
    // Made meanwhile, by another tap or another phone.
    const again = await mine()
    if (again) return again
    throw error
  }
}

let running: Promise<void> = Promise.resolve()

/** Fills in the exercises this account has none kept for. Throws without a network. */
export function ensureExercises(goal: Goal): Promise<void> {
  const next = running.catch(() => {}).then(async () => {
    await loadGoals()
    const owner = useGoalStore.getState().owner
    for (const move of movesOf(goal)) {
      if (useGoalStore.getState().exercises[move]) continue
      const exercise = await find(goal, move)
      if (useGoalStore.getState().owner !== owner) return
      keep({ exercises: { ...useGoalStore.getState().exercises, [move]: exercise } })
    }
  })
  running = next
  return next
}
