import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, type Exercise } from '@lyftr/shared'
import { ExerciseFormCard } from './ExerciseFormCard'

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

const run = { id: 9, name: 'Running', muscle_group: 'quadriceps', equipment: 'other', tracking_type: 'distance_time' } as unknown as Exercise
const noop = () => {}

const card = (extra: object) => (
  <ExerciseFormCard
    index={0} notes="" restSeconds={90} unit="kg"
    onRemove={noop} onNotesChange={noop} onAddSet={noop} onRemoveSet={noop} onUpdateSet={noop} onRestChange={noop}
    sets={[{ set_number: 1, reps: 0, weight: 0 }]}
    {...extra}
  />
)

beforeEach(async () => { await i18n.changeLanguage('en') })

describe('ExerciseFormCard', () => {
  it('ExerciseFormCard marks a warm-up set', async () => {
    await render(card({
      exercise: undefined,
      sets: [{ set_number: 7, reps: 10, weight: 40, is_warmup: true }, { set_number: 8, reps: 8, weight: 60 }],
    }))
    expect(screen.getByLabelText('Warm-up 1')).toBeTruthy()
    expect(screen.getByText('W')).toBeTruthy()
    expect(screen.getByLabelText('Set 1')).toBeTruthy()
    expect(screen.queryByText('7')).toBeNull()
    expect(screen.queryByText('8')).toBeNull()
  })

  it('ExerciseFormCard shows distance and time for a run when typed, weight and reps otherwise', async () => {
    const onUpdateSet = jest.fn()
    const view = await render(card({ exercise: run, typedSets: true, onUpdateSet, sets: [{ set_number: 1, reps: 0, weight: 0, duration: 90, distance: 5200 }] }))
    expect(screen.getByText('Distance (km)')).toBeTruthy()
    expect(screen.getByText('Time')).toBeTruthy()
    expect(screen.queryByText('Reps')).toBeNull()
    expect(screen.getByLabelText('Set time').props.value).toBe('1:30')
    await fireEvent.changeText(screen.getByLabelText('Set time'), '200')
    expect(onUpdateSet).toHaveBeenCalledWith(0, 0, 'duration', '120')
    await view.unmount()

    await render(card({ exercise: run, onUpdateSet }))
    expect(screen.getByText('Reps')).toBeTruthy()
    expect(screen.queryByText('Time')).toBeNull()
  })
})

describe('ExerciseFormCard set options', () => {
  it('replaces the row X with the options button once warm-up and RPE callbacks are given', async () => {
    await render(card({
      exercise: undefined,
      onSetWarmup: jest.fn(), onSetRpe: jest.fn(),
      sets: [{ set_number: 1, reps: 10, weight: 40, rpe: 8.5 }],
    }))
    expect(screen.getByRole('button', { name: /^Set 1 options,/ })).toBeTruthy()
    expect(screen.queryByLabelText('Remove set')).toBeNull()
    expect(screen.getByText('RPE 8.5')).toBeTruthy()
  })

  it('keeps the plain X without them (the program editors)', async () => {
    await render(card({ exercise: undefined, sets: [{ set_number: 1, reps: 10, weight: 40 }] }))
    expect(screen.getByLabelText('Remove set')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /options,/ })).toBeNull()
  })
})
