import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { addDays, daysAgoStr, formatDay, i18n, suggestNextDay, todayStr, type Program, type UserSettings } from '@lyftr/shared'
import { homeNext } from './homeNext'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const day = (id: number, name: string) => ({ id, order_index: id, is_rest_day: false, name, exercises: [{ id: 1, sets: [] }] })
const plan = { id: 5, name: 'Starter plan', created_at: '', current_day_index: 0, days: [day(1, 'Full body A'), day(2, 'Full body B')] } as unknown as Program
const settings = (over: Partial<UserSettings> = {}) => ({ onboarded_at: '2026-12-21T00:00:00Z', goal: 'build_muscle', days_per_week: 3, experience: 'new', equipment: [], ...over }) as UserSettings
const home = (over: Partial<Parameters<typeof homeNext>[0]> = {}) =>
  homeNext({ sessionName: null, programs: [plan], programsMissing: false, queued: [], trained: [], settings: settings(), ...over })

beforeEach(() => i18n.changeLanguage('en'))

describe('homeNext', () => {
  it('a workout in progress comes before everything', () => {
    expect(home({ sessionName: 'Full body A', programsMissing: true })).toEqual({ kind: 'live', name: 'Full body A' })
  })

  it('names the first workout, then the next one with its day', () => {
    expect(home()).toMatchObject({ kind: 'plan', name: 'Full body A', when: 'Your first workout' })
    const today = todayStr()
    const next = suggestNextDay(3, today)
    expect(home({ trained: [today] })).toMatchObject({ when: `Next workout, ${formatDay(next, 'weekdayLong')}` })
    expect(home({ trained: [daysAgoStr(20)] })).toMatchObject({ when: 'Next workout, today' })
    expect(home({ trained: [today], settings: settings({ days_per_week: 7 }) })).toMatchObject({
      // On a Sunday tomorrow is a new week; either way seven a week is every day.
      when: 'Next workout, tomorrow',
    })
    expect(addDays(today, 1) > today).toBe(true)
  })

  it('names no day to someone who never said how often they train', () => {
    expect(home({ trained: [todayStr()], settings: settings({ days_per_week: 0 }) })).toMatchObject({ when: 'Next workout' })
  })

  it('a workout still waiting to upload moves the plan on', () => {
    expect(home({ queued: [{ program_id: 5, program_day_id: 1, started_at: 'x' }], trained: [todayStr()] })).toMatchObject({ name: 'Full body B' })
  })

  it('without a plan, offers to build one and says what it is built from', () => {
    expect(home({ programs: [] })).toEqual({ kind: 'build', assumed: false })
    expect(home({ programs: [], settings: settings({ goal: '', days_per_week: 0, experience: '' }) })).toEqual({ kind: 'build', assumed: true })
  })

  it('leaves someone who trains without a plan their start button', () => {
    const trained = [daysAgoStr(1), daysAgoStr(3), daysAgoStr(5)]
    expect(home({ programs: [], trained })).toEqual({ kind: 'free', canBuild: true })
    expect(home({ programs: [], trained, settings: settings({ goal: '', days_per_week: 0, experience: '' }) })).toEqual({ kind: 'free', canBuild: false })
  })

  it('never offers to build on a server older than onboarding, or beside a program', () => {
    const { onboarded_at: _drop, ...older } = settings()
    expect(home({ programs: [], settings: older as UserSettings })).toEqual({ kind: 'free', canBuild: false })
    expect(home({ programs: [{ ...plan, days: [] }] })).toEqual({ kind: 'free', canBuild: false })
  })

  it('a failed read of the programs is not "no plan"', () => {
    expect(home({ programs: [], programsMissing: true })).toEqual({ kind: 'failed' })
  })
})
