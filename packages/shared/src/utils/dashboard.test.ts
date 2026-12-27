import { greeting, nextPlannedDay, nextStartableDay } from './dashboard'
import type { Program } from '../types'
import { i18n } from '../i18n'
import es from '../i18n/locales/es.json'

// Tests that switch language restore English, so no other test sees Spanish.
afterEach(() => i18n.changeLanguage('en'))

describe('nextStartableDay', () => {
  // `todaysDay` indexes program.days by current_day_index — the server's "next
  // workout day after the last logged one" — so the fixtures must carry it.
  const prog = (id: number, currentDayIndex: number, days: Partial<Program['days'][number]>[]): Program =>
    ({
      id, name: `P${id}`, current_day_index: currentDayIndex,
      days: days.map((d, i) => ({ id: id * 10 + i, order_index: i, is_rest_day: false, name: '', exercises: [], ...d })),
    } as Program)

  const withExercises = { exercises: [{ id: 1 }] as never }

  it('returns null when nothing is startable', () => {
    expect(nextStartableDay([])).toBeNull()
    // A rest day and an empty workout day are both unstartable.
    expect(nextStartableDay([prog(1, 0, [{ is_rest_day: true }])])).toBeNull()
    expect(nextStartableDay([prog(2, 0, [{ exercises: [] }])])).toBeNull()
  })

  it('skips a program whose due day is a rest day', () => {
    const resting = prog(1, 1, [withExercises, { is_rest_day: true }])
    const ready = prog(2, 0, [withExercises])
    expect(nextStartableDay([resting, ready])?.program.id).toBe(2)
  })

  it('picks the first program that has a startable day today', () => {
    const empty = prog(1, 0, [{ exercises: [] }])
    const ready = prog(2, 0, [withExercises])
    expect(nextStartableDay([empty, ready])?.program.id).toBe(2)
  })

  it('scans programs in order, so an earlier one wins a tie', () => {
    const a = prog(1, 0, [withExercises])
    const b = prog(2, 0, [withExercises])
    expect(nextStartableDay([a, b])?.program.id).toBe(1)
  })

  it('returns the due day itself, not just the program', () => {
    const p = prog(1, 1, [{ exercises: [] }, withExercises])
    expect(nextStartableDay([p])?.day.id).toBe(11)
  })
})

describe('greeting', () => {
  const at = (h: number) => new Date(2026, 0, 15, h, 30)

  it('splits the day at noon and 5pm', () => {
    expect(greeting(at(0), 'Sam')).toBe('Good morning, Sam')
    expect(greeting(at(11), 'Sam')).toBe('Good morning, Sam')
    expect(greeting(at(12), 'Sam')).toBe('Good afternoon, Sam')
    expect(greeting(at(16), 'Sam')).toBe('Good afternoon, Sam')
    expect(greeting(at(17), 'Sam')).toBe('Good evening, Sam')
    expect(greeting(at(23), 'Sam')).toBe('Good evening, Sam')
  })

  it('reads the time it is given, not the clock', () => {
    // Taking `now` as an argument is what lets the caller sample it per mount; web
    // previously read a module-load constant, which went stale across midnight.
    expect(greeting(at(9), 'Sam')).toBe('Good morning, Sam')
    expect(greeting(at(21), 'Sam')).toBe('Good evening, Sam')
  })

  it('is the greeting alone when there is no name', () => {
    // useDisplayName hands the common.anonymousName word to a nameless account; the sentence
    // leaves it out.
    expect(greeting(at(9), 'there')).toBe('Good morning')
    expect(greeting(at(9))).toBe('Good morning')
  })

  it('in es puts the name in the sentence, and drops it when there is none', async () => {
    await i18n.changeLanguage('es')
    expect(greeting(at(9), 'Sam')).toBe('Buenos días, Sam')
    expect(greeting(at(14), 'Sam')).toBe('Buenas tardes, Sam')
    // The nameless word is "usuario" in es; the greeting must not read "Buenos días, usuario".
    expect(greeting(at(9), es.common.anonymousName)).toBe(es.home.greeting.morning_anonymous)
    expect(greeting(at(21), es.common.anonymousName)).toBe(es.home.greeting.evening_anonymous)
  })
})
describe('nextPlannedDay', () => {
  const day = (id: number, order: number) => ({ id, order_index: order, is_rest_day: false, name: `D${id}`, exercises: [{ id: 1 }] })
  const plan = { id: 1, name: 'P', created_at: '', current_day_index: 0, days: [day(10, 0), day(11, 1), day(12, 2)] } as unknown as Program
  const queued = (program_day_id: number, started_at: string, program_id = 1) => ({ program_id, program_day_id, started_at })

  it('is the server\'s due day when nothing waits to upload', () => {
    expect(nextPlannedDay([plan], [])?.day.id).toBe(10)
    expect(nextPlannedDay([], [queued(10, 'x')])).toBeNull()
  })

  it('moves on past the latest queued workout of that plan', () => {
    expect(nextPlannedDay([plan], [queued(10, '2026-12-21T10:00:00Z')])?.day.id).toBe(11)
    expect(nextPlannedDay([plan], [queued(11, '2026-12-22T10:00:00Z'), queued(10, '2026-12-21T10:00:00Z')])?.day.id).toBe(12)
    expect(nextPlannedDay([plan], [queued(12, '2026-12-21T10:00:00Z')])?.day.id).toBe(10)
  })

  it('ignores another plan\'s, and a day the plan no longer has', () => {
    expect(nextPlannedDay([plan], [queued(10, 'x', 2), queued(99, 'y')])?.day.id).toBe(10)
  })
})
