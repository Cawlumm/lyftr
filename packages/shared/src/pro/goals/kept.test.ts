import type { GoalState } from './next'
import { changedDocs, docsOf, keptOf, type SyncedGoals } from './kept'

const state = (more: Partial<GoalState> = {}): GoalState => ({ goal: 'pushups', began: '2026-03-01', start: 2, moves: [], sessions: [], ...more })
const kept = (more: Partial<SyncedGoals> = {}): SyncedGoals => ({
  current: 'pushups', why: null, days: null, aim: null, freeTold: false, worn: [], showGear: true, closer: null, stayed: null,
  states: { pushups: state() }, planned: {}, told: [], exercises: {}, uids: {}, won: { gear: [], plates: [], reached: [] }, ...more,
})
const union = (...all: SyncedGoals[]) => keptOf(all.flatMap(docsOf))

it('reads back what it wrote', () => {
  const full = kept({
    why: 'fun', days: 2, aim: 4, freeTold: true, worn: ['belt'], told: ['belt'], showGear: false,
    planned: { '2026-03-02': 2 },
    states: { pushups: state({
      row: false, days: 2,
      moves: [{ at: '2026-03-03T10:00:00.000Z', day: '2026-03-03', to: 3 }],
      sessions: [{ started_at: '2026-03-02T10:00:00.000Z', step: 2 }],
      tries: [{ at: '2026-03-04T10:00:00.000Z', day: '2026-03-04', to: 4, ok: false }],
    }) },
  })
  const back = keptOf(docsOf(full))
  expect({ uids: {}, won: { gear: [], plates: [], reached: [] }, ...back.kept, exercises: {} }).toEqual(full)
})

it('keeps a field added later to a goal, whatever it is', () => {
  const more = kept({ states: { pushups: state({ pain: { at: 'x', day: '2026-03-02' } } as object) } })
  expect(keptOf(docsOf(more)).kept.states!.pushups).toMatchObject({ pain: { at: 'x', day: '2026-03-02' } })
})

it('names every document with a uid a server takes', () => {
  for (const doc of docsOf(kept({ planned: { '2026-03-02': 3 }, told: ['headband'] }))) expect(doc.uid).toMatch(/^[-_0-9a-zA-Z]{1,64}$/)
})

it('unions what two phones each did, also with one clock a day wrong', () => {
  const a = kept({ states: { pushups: state({
    sessions: [{ started_at: '2026-03-02T10:00:00.000Z', step: 2 }],
    moves: [{ at: '2026-03-02T11:00:00.000Z', day: '2026-03-02', to: 3 }],
  }) }, planned: { '2026-03-02': 3 } })
  // This clock is a day ahead, and it began higher.
  const b = kept({ states: { pushups: state({ began: '2026-03-02', start: 4, sessions: [{ started_at: '2026-03-03T10:00:30.000Z', step: 4 }] }) }, planned: { '2026-03-02': 2 } })
  for (const { kept: both } of [union(a, b), union(b, a)]) {
    const s = both.states!.pushups!
    expect(s.sessions!.map((x) => x.started_at)).toEqual(['2026-03-02T10:00:00.000Z', '2026-03-03T10:00:30.000Z'])
    expect(s.moves.map((m) => m.to)).toEqual([3])
    expect(s).toMatchObject({ start: 4, began: '2026-03-01' })
    expect(both.planned).toEqual({ '2026-03-02': 2 })
  }
})

it('says only what changed, a choice put back to nothing included', () => {
  const before = kept({ worn: ['belt'] })
  expect(changedDocs(before, kept({ worn: ['belt'] }))).toEqual([])
  expect(changedDocs(before, kept({ worn: [], current: null })).map((d) => d.body.field).sort()).toEqual(['current', 'worn'])
})

const ex = (uid: string, name: string, custom = true) => ({ id: 1, uid, name, is_custom: custom }) as never

it('keeps every exercise two phones log one move as', () => {
  const { kept: both, names } = union(kept({ exercises: { knee_pushup: ex('aaa', 'Knee push-up') } }), kept({ exercises: { knee_pushup: ex('bbb', 'Knee push-up') } }))
  expect(Object.entries(both.uids!).map(([uid, x]) => [uid, x.move])).toEqual([['aaa', 'knee_pushup'], ['bbb', 'knee_pushup']])
  // Where there is a uid, the name is not what is gone by.
  expect(names).toEqual({})
})

it('goes by name only for a move written without a uid, as the first build did', () => {
  const { kept: read, names } = keptOf([{ uid: 'goal-ex-floor_pushup', body: { part: 'exercise', move: 'floor_pushup', name: 'Pushups', custom: false } }])
  expect(names).toEqual({ floor_pushup: { name: 'Pushups', custom: false } })
  expect(read.uids).toBeUndefined()
})

it('adds up what was earned, and never takes it back', () => {
  const { kept: both } = union(kept({ won: { gear: ['headband'], plates: ['pushups-1'], reached: [] } }), kept({ won: { gear: ['medal'], plates: ['pushups-1', 'pushups-2'], reached: ['pushups'] } }))
  expect(both.won).toEqual({ gear: ['headband', 'medal'], plates: ['pushups-1', 'pushups-2'], reached: ['pushups'] })
})

/** What a later app may write: a goal, a step, a move, a part and values that this one has no word for. */
const LATER = ([
  ['squat-b-2026-03-01-2', { part: 'begin', goal: 'squat', began: '2026-03-01', start: 2 }],
  ['squat-f-row', { part: 'field', goal: 'squat', field: 'row', value: false }],
  ['squat-s-1', { part: 'session', goal: 'squat', value: { started_at: '2026-03-02T10:00:00.000Z', step: 2 } }],
  ['squat-m-1', { part: 'move', goal: 'squat', value: { at: '2026-03-02T10:00:00.000Z', day: '2026-03-02', to: 3 } }],
  ['constructor-b-1', { part: 'begin', goal: 'constructor', began: '2026-03-01', start: 1 }],
  ['pushups-b-2026-02-01-40', { part: 'begin', goal: 'pushups', began: '2026-02-01', start: 40 }],
  ['pushups-m-2-40', { part: 'move', goal: 'pushups', value: { at: '2026-03-05T10:00:00.000Z', day: '2026-03-05', to: 40 } }],
  ['pushups-s-3', { part: 'session', goal: 'pushups', value: { started_at: '2026-03-06T10:00:00.000Z', step: 40 } }],
  ['pushups-s-4', { part: 'session', goal: 'pushups', value: { when: 'told another way' } }],
  ['pushups-n-1', { part: 'note', goal: 'pushups', value: 'x' }],
  ['c-current', { part: 'choice', field: 'current', value: 'squat' }],
  ['c-mood', { part: 'choice', field: 'mood', value: 'x' }],
  ['week-2026-03-02-4', { part: 'week', week: '2026-03-02', days: 4 }],
  ['week-2026-03-09', { part: 'week', week: '2026-03-09' }],
  ['ex-goblet-u1', { part: 'exercise', move: 'goblet_squat', uid: 'u1', name: 'Goblet squat', custom: false }],
  ['ex-goblet', { part: 'exercise', move: 'goblet_squat', name: 'Goblet squat', custom: false }],
  ['won-plates-squat-3', { part: 'won', what: 'plates', value: 'squat-3' }],
  ['won-plates-pushups-40', { part: 'won', what: 'plates', value: 'pushups-40' }],
  ['won-reached-squat', { part: 'won', what: 'reached', value: 'squat' }],
] as const).map(([uid, body]) => ({ uid: `goal-${uid}`, kind: 'goal' as const, day: null, body }))

it('passes over what a later app wrote, and reads the rest as if it were not there', () => {
  const mine = docsOf(kept({ planned: { '2026-03-02': 3 }, won: { gear: ['belt'], plates: ['pushups-1'], reached: [] },
    states: { pushups: state({ sessions: [{ started_at: '2026-03-02T10:00:00.000Z', step: 2 }] }) } })).filter((d) => d.body.field !== 'current')
  const alone = keptOf(mine)
  expect(keptOf([...LATER, ...mine])).toEqual(alone)
  expect(keptOf([...mine, ...LATER])).toEqual(alone)
  expect(keptOf(LATER)).toEqual({ kept: {}, names: {} })
})

it('passes over a choice kept in another shape, and one it can read stays', () => {
  const choice = (field: string, value: unknown) => ({ uid: `goal-c-${field}`, body: { part: 'choice', field, value } })
  const odd = [
    choice('current', { goal: 'pushups' }), choice('why', ['fun']), choice('days', 4), choice('aim', '4'), choice('freeTold', 'yes'),
    choice('worn', { head: 'headband' }), choice('showGear', null), choice('closer', 3), choice('stayed', {}),
  ]
  expect(keptOf(odd).kept).toEqual({})
  expect(keptOf([choice('worn', ['belt', 3])]).kept).toEqual({})
  const fine = { current: null, why: 'health', days: 3, aim: 12, freeTold: true, worn: ['cape'], showGear: false, closer: 'pushups-3', stayed: null }
  expect(keptOf(Object.entries(fine).map(([field, value]) => choice(field, value))).kept).toEqual(fine)
})

it('reads a session of a known goal without the moves it does not have, and a field in another shape not at all', () => {
  const session = { started_at: '2026-03-02T10:00:00.000Z', step: 2 }
  const read = (more: object, fields: object = {}) =>
    keptOf(docsOf(kept({ states: { pushups: state({ sessions: [{ ...session, ...more }], ...fields } as object) } }))).kept.states!.pushups!
  expect(read({ asked: { ring_dip: [5, 5], counter_pushup: [8, 8], floor_pushup: 'x' }, confirmed: [{ move: 'ring_dip', reps: 5 }, null, { move: 'counter_pushup', reps: 8 }, { move: 'counter_pushup', reps: '8' }], tempo: 3 }).sessions)
    .toEqual([{ ...session, tempo: 3, asked: { counter_pushup: [8, 8] }, confirmed: [{ move: 'counter_pushup', reps: 8 }] }])
  expect(read({ asked: 'x', confirmed: { a: 1 } }).sessions).toEqual([session])
  const odd = read({}, { row: 'maybe', days: 5 })
  expect(odd).not.toHaveProperty('row')
  expect(odd).not.toHaveProperty('days')
  expect(read({}, { row: false, days: 2 })).toMatchObject({ row: false, days: 2 })
})
