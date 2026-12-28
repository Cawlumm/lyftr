// The Jest half of the diary and list cases: each step is one request, made here with the phone's
// functions. backend/controllers/shared_food_cases_test.go makes the same requests through the
// server's handlers. A day written "day-3" is three days before today.
import { addDays, daysBetween } from '../../utils/dateUtils'
import {
  dateRefusal, deleteFood, foodByDay, foodHistory, foodStats, getFood, logFood, updateFood,
  type FoodRequest, type FoodRow, type OwnFoodRow,
} from '../foodDiary'
import { deleteOwnFood, deleteSavedFood, savedFoods, saveFood, usualFood, type SavedFoodRow, type SaveFoodRequest } from '../foodLists'

export interface FoodStep {
  op: string
  id?: number
  date?: string
  hour?: number
  days?: string
  req?: unknown
  workout?: { started_at: string; tz_offset_minutes?: number }
}

const TODAY = '2026-03-01'
const START = Date.parse('2026-03-01T12:00:00Z')

const relative = (day: string): string => (day.startsWith('day') ? addDays(TODAY, Number(day.slice(3))) : day)
const asRelative = (day: string): string => (day > TODAY ? `day+${daysBetween(TODAY, day)}` : day === TODAY ? 'day+0' : `day-${daysBetween(day, TODAY)}`)

// The row as an answer names it.
const plain = <T extends { created_at?: string; tz_offset_minutes?: number }>({ created_at: _made, tz_offset_minutes: _offset, ...row }: T) => row

export function runFoodSteps({ actions }: { actions: FoodStep[] }): unknown[] {
  let rows: FoodRow[] = []
  let own: OwnFoodRow[] = []
  let saved: SavedFoodRow[] = []
  const workouts: NonNullable<FoodStep['workout']>[] = []
  const deleted = new Set<string>()
  const made = { log: 0, own: 0, saved: 0 }

  return actions.map((a, i) => {
    const now = new Date(START + i * 1000).toISOString()
    const refused = (r: object) => ('code' in r ? r : null)
    const ok = (data: unknown, status = 200) => ({ status, data })
    const listed = (list: unknown) => (Array.isArray(list) && !list.length ? ok([]) : ok(list))

    switch (a.op) {
      case 'log':
      case 'update': {
        let req = a.req as FoodRequest
        if (req.logged_on) req = { ...req, logged_on: relative(req.logged_on) }
        const done = a.op === 'log'
          ? logFood(rows, own, deleted, req, made.log + 1, made.own + 1, now)
          : updateFood(rows, own, a.id!, req, made.own + 1, now)
        if ('code' in done) return done
        rows = [...rows.filter((r) => r.id !== done.log.id), done.log]
        made.log = Math.max(made.log, done.log.id)
        if (done.own) {
          own = [...own.filter((o) => o.id !== done.own!.id), done.own]
          made.own = Math.max(made.own, done.own.id)
        }
        // A day written from today is named by the server's real today: its list says it, not this.
        if ((a.req as FoodRequest).logged_on?.startsWith('day')) return { status: done.status }
        return { status: done.status, offset: done.log.tz_offset_minutes, data: plain(done.log) }
      }
      case 'delete': {
        const done = deleteFood(rows, a.id!)
        if ('code' in done) return done
        done.retired.forEach((id) => deleted.add(id))
        rows = rows.filter((r) => !done.removed.includes(r.id))
        return ok({ deleted: true })
      }
      case 'get': {
        const row = getFood(rows, a.id!)
        return 'code' in row ? row : ok(plain(row))
      }
      case 'list':
        return refused(dateRefusal(a.date!) ?? {}) ?? listed(foodByDay(rows, a.date!).map(plain))
      case 'stats':
        return refused(dateRefusal(a.date!) ?? {}) ?? ok(foodStats(rows, workouts, a.date!))
      case 'history':
        return ok(foodHistory(rows, TODAY, Number(a.days)).map((p) => ({ ...p, date: asRelative(p.date) })))
      case 'workout':
        workouts.push({ ...a.workout! })
        return null
      case 'usual': {
        const answer = usualFood(rows, own, { date: a.date!, hour: a.hour! }, 7)
        if ('code' in answer) return answer
        const { user_id: _user, ...data } = answer
        return ok(data)
      }
      case 'saved':
        return ok(savedFoods(saved).map(plain))
      case 'save': {
        const done = saveFood(saved, a.req as SaveFoodRequest, made.saved + 1, now)
        if ('code' in done) return done
        if (done.status === 201) {
          saved = [...saved, done.food]
          made.saved = done.food.id
        }
        return ok(plain(done.food), done.status)
      }
      case 'unsave':
      case 'deleteOwn': {
        const done = a.op === 'unsave' ? deleteSavedFood(saved, a.id!) : deleteOwnFood(own, a.id!)
        if ('code' in done) return done
        if (a.op === 'unsave') saved = saved.filter((s) => s.id !== a.id)
        else own = own.filter((o) => o.id !== a.id)
        return ok({ deleted: true })
      }
      default:
        throw new Error(`op ${a.op}`)
    }
  })
}
