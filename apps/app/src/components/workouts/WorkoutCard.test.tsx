import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { calcVolume, displayVolume, i18n, type Workout } from '@lyftr/shared'
import { WorkoutCard } from './WorkoutCard'

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
jest.mock('../../lib/lyftr', () => ({ client: { workoutAPI: { delete: jest.fn() } } }))
jest.mock('../../theme/useTheme', () => ({ useTheme: () => ({ colors: { txMuted: '#999', txPrimary: '#000' }, brand: { error: '#f00', errorSoft: '#f66' }, accent: '#0af', isDark: false, mode: 'light' }) }))
jest.mock('./ExerciseImage', () => ({ ExerciseImage: () => null }))

const ex = (sets: object[]) => ({ id: 1, exercise_id: 1, exercise: { name: 'x' }, sets })
const workout = (exercises: object[]) =>
  ({ id: 1, name: 'Day', duration: 3600, started_at: '2026-12-01T10:00:00Z', tz_offset_minutes: 0, exercises }) as unknown as Workout

beforeEach(async () => { await i18n.changeLanguage('en') })

describe('WorkoutCard', () => {
  it('WorkoutCard volume matches calcVolume', async () => {
    const w = workout([ex([{ reps: 10, weight: 100 }, { reps: 10, weight: 1000, is_warmup: true }, { reps: 0, weight: 50, duration: 60 }])])
    await render(<WorkoutCard workout={w} unit="lb" onPress={() => {}} onDeleted={() => {}} />)
    expect(calcVolume(w)).toBe(1000)
    expect(screen.getByText(`${displayVolume(calcVolume(w), 'lb').toLocaleString()} lb`)).toBeTruthy()
  })

  it('WorkoutCard shows distance and no volume for a run', async () => {
    const w = workout([ex([{ reps: 0, weight: 0, duration: 1500, distance: 5000 }])])
    await render(<WorkoutCard workout={w} unit="kg" onPress={() => {}} onDeleted={() => {}} />)
    expect(screen.getByText('5 km')).toBeTruthy()
    expect(screen.queryByText(/ kg$/)).toBeNull()
  })

  it('WorkoutCard shows miles when the distance unit is mi even for a kg account', async () => {
    const w = workout([ex([{ reps: 0, weight: 0, duration: 1500, distance: 1609.344 }])])
    await render(<WorkoutCard workout={w} unit="kg" distanceUnit="mi" onPress={() => {}} onDeleted={() => {}} />)
    expect(screen.getByText('1 mi')).toBeTruthy()
  })

  it('WorkoutCard writes volume in the reader\'s notation (es)', async () => {
    await i18n.changeLanguage('es')
    const w = workout([ex([{ reps: 10, weight: 278.5 }])])
    await render(<WorkoutCard workout={w} unit="lb" onPress={() => {}} onDeleted={() => {}} />)
    expect(screen.getByText('2.785 lb')).toBeTruthy()
    const big = workout([ex([{ reps: 10, weight: 1875 }])])
    await render(<WorkoutCard workout={big} unit="lb" onPress={() => {}} onDeleted={() => {}} />)
    expect(screen.getByText('18,8k lb')).toBeTruthy()
  })
})
