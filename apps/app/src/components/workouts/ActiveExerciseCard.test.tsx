import { renderHook, act, render, screen, fireEvent, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, useNumericText, type ActiveSessionExercise } from '@lyftr/shared'
import { ActiveExerciseCard, SupersetStatusToast } from './ActiveExerciseCard'
import { useSettingsStore } from '../../lib/lyftr'

// Same preamble as the other component tests: expo-router can't load under bare jest, and
// the card reaches it directly and via useTheme -> lib/lyftr.
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() },
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

// Regression guard for the defect review found in #146: sanitizeNumericInput was wired
// into ActiveExerciseCard, but the weight field had no useNumericText buffer. Its `value`
// is re-derived from a *number* in the session store on every keystroke, so typing "12."
// stored Number("12.") === 12, re-rendered as "12", and RN pushed that back into the
// native field — deleting the separator before the fractional digit could be typed.
//
// Net effect: #141 was declared fixed while the List view, which is the *default* workout
// layout (`workout_layout ?? 'list'`), still could not accept 12,5 or 12.5 at all.
//
// The helper's own rules live in packages/shared number.test.ts. What is worth pinning
// here is the part that was actually missing: the buffer has to survive a parent that
// round-trips the value through Number(). Rendering the whole card would need the theme,
// router and session store mocked to assert the same one thing.
// Loaded, so the unit is the account's own and the fields take numbers.
beforeEach(() => useSettingsStore.setState({ loaded: true, loadFailed: false }))

describe('ActiveExerciseCard weight entry', () => {
  it('keeps a trailing separator when the parent re-derives value through Number()', async () => {
    const { result, rerender } = await renderHook((v: string) => useNumericText(v), {
      initialProps: '',
    })

    await act(async () => result.current[1]('12.'))
    expect(result.current[0]).toBe('12.')

    // Exactly what the card does: Number('12.') is 12, stored, handed back as '12'.
    await rerender(String(Number('12.')))

    // Without the buffer this reads '12' and the fraction is unreachable.
    expect(result.current[0]).toBe('12.')

    await act(async () => result.current[1]('12.5'))
    expect(result.current[0]).toBe('12.5')
  })

  it('still follows the parent when the weight genuinely changes elsewhere', async () => {
    const { result, rerender } = await renderHook((v: string) => useNumericText(v), {
      initialProps: '100',
    })
    await rerender('102.5')
    expect(result.current[0]).toBe('102.5')
  })
})

const exercise = {
  exercise_id: 1,
  exercise: { id: 1, name: 'Bench Press', muscle_group: 'chest' },
  notes: '',
  sets: [{ set_number: 1, target_reps: 8, target_weight: 100, actual_reps: 0, actual_weight: 0, completed: false }],
} as unknown as ActiveSessionExercise

describe('ActiveExerciseCard copy', () => {
  it('reads its column headers and add-set label from the catalog in Spanish', async () => {
    await i18n.changeLanguage('es')
    const noop = () => {}
    const view = await render(
      <ActiveExerciseCard
        index={0} ex={exercise} isActive isLast wUnit="kg" weightUnit="kg"
        onCardLayout={noop} onRemoveExercise={noop} onNotesChange={noop} onAddSet={noop} onRemoveSet={noop} onSetWarmup={noop} onSetRpe={noop}
        onUpdateSet={noop} onCompleteSet={noop} onJumpToExercise={noop} onRequestFinish={noop}
      />,
    )
    try {
      expect(screen.getByText('Peso (kg)')).toBeTruthy()
      expect(screen.getByText('Agregar serie')).toBeTruthy()
      expect(screen.getByText('0/1 series')).toBeTruthy()
      expect(screen.queryByText('Add set')).toBeNull()
    } finally {
      // Unmount first: restoring English under a mounted tree is a state update outside act.
      await view.unmount()
      await i18n.changeLanguage('en')
    }
  })
})

describe('ActiveExerciseCard superset member', () => {
  const noop = () => {}
  const card = (extra: object) => (
    <ActiveExerciseCard
      index={0} ex={exercise} isActive isLast wUnit="kg" weightUnit="kg"
      onCardLayout={noop} onRemoveExercise={noop} onNotesChange={noop} onAddSet={noop} onRemoveSet={noop} onSetWarmup={noop} onSetRpe={noop}
      onUpdateSet={noop} onCompleteSet={noop} onJumpToExercise={noop} onRequestFinish={noop}
      {...extra}
    />
  )

  it('tags the thumbnail with its place and no longer draws a rail or badge', async () => {
    await i18n.changeLanguage('en')
    await render(card({ supersetLetter: 'A', supersetPosition: 1, supersetTotal: 2 }))
    expect(screen.getByText('A1')).toBeTruthy()
    expect(screen.queryByText(/^Superset A/)).toBeNull()
  })

  it('shows the up-next pill only when asked', async () => {
    await i18n.changeLanguage('en')
    const view = await render(card({ supersetLetter: 'A', supersetPosition: 2, supersetTotal: 2, upNext: true }))
    expect(screen.getByText('Up next')).toBeTruthy()
    await view.unmount()
    await render(card({ supersetLetter: 'A', supersetPosition: 2, supersetTotal: 2 }))
    expect(screen.queryByText('Up next')).toBeNull()
  })

  it('offers "Superset with…" for an exercise on its own and "Remove from superset A" for a member', async () => {
    await i18n.changeLanguage('en')
    const onPairWith = jest.fn()
    const onRemoveFromSuperset = jest.fn()
    const view = await render(card({ onPairWith, onRemoveFromSuperset }))
    await fireEvent.press(screen.getByLabelText('More options'))
    await fireEvent.press(await screen.findByText('Superset with…'))
    await waitFor(() => expect(onPairWith).toHaveBeenCalledWith(0))
    await view.unmount()
    await render(card({ onPairWith, onRemoveFromSuperset, supersetLetter: 'A', supersetPosition: 1, supersetTotal: 2 }))
    await fireEvent.press(screen.getByLabelText('More options'))
    await fireEvent.press(await screen.findByText('Remove from superset A'))
    await waitFor(() => expect(onRemoveFromSuperset).toHaveBeenCalledWith(0))
  })

  it('has no menu without onPairWith', async () => {
    await i18n.changeLanguage('en')
    await render(card({}))
    expect(screen.queryByLabelText('More options')).toBeNull()
  })
})

describe('ActiveExerciseCard help', () => {
  const noop = () => {}
  const steps = ['Sit down and put your feet on the platform, about as wide as your shoulders, toes slightly out.', 'Lower it.', 'Push.', 'Lock the pins.']
  const leg = { ...exercise, exercise: { ...exercise.exercise, name: 'Leg Press', equipment: 'machine', instructions: steps }, sets: [1, 2].map((n) => ({ ...exercise.sets[0], set_number: n, target_weight: 0 })) } as unknown as ActiveSessionExercise
  const card = (ex: ActiveSessionExercise, extra: object = {}) => (
    <ActiveExerciseCard
      index={0} ex={ex} isActive isLast wUnit="lb" weightUnit="lbs"
      onCardLayout={noop} onRemoveExercise={noop} onNotesChange={noop} onAddSet={noop} onRemoveSet={noop} onSetWarmup={noop} onSetRpe={noop}
      onUpdateSet={noop} onCompleteSet={noop} onJumpToExercise={noop} onRequestFinish={noop} {...extra}
    />
  )
  beforeEach(() => i18n.changeLanguage('en'))

  it('the how-to starts folded and opens on every step', async () => {
    await render(card(leg))
    expect(screen.queryByText('Lower it.')).toBeNull()
    await fireEvent.press(screen.getByLabelText('How to do it, Leg Press'))
    expect(screen.getByText('Lock the pins.')).toBeTruthy()
    expect(screen.queryByText('Show every step')).toBeNull()
  })

  it('open from the start it shows the start of the first step in whole sentences, and the rest on a tap', async () => {
    const first = 'Sit down with your feet flat. (Note: we use the medium stance here.) ' + 'Set the seat to your height. '.repeat(20).trim()
    await render(card({ ...leg, exercise: { ...leg.exercise, instructions: [first, ...steps] } }, { howToOpen: true }))
    const shown = screen.getByText(/^Sit down with your feet flat\. Set the seat/)
    expect(shown.props.children.length).toBeLessThanOrEqual(200)
    expect(shown.props.children).toMatch(/height\.$/)
    expect(shown.props.numberOfLines).toBeUndefined()
    expect(screen.queryByText('Lower it.')).toBeNull()
    await fireEvent.press(screen.getByText('Show every step'))
    expect(screen.getByText(first)).toBeTruthy()
    expect(screen.getByText('Lock the pins.')).toBeTruthy()
  })

  const ticked = (n: number) => ({ ...leg, sets: leg.sets.map((s, i) => ({ ...s, completed: i < n })) })

  it('folds by itself once a set is done, and un-ticking does not bring it back', async () => {
    const view = await render(card(leg, { howToOpen: true }))
    expect(screen.getByText('Show every step')).toBeTruthy()
    await view.rerender(card(ticked(1), { howToOpen: true }))
    expect(screen.queryByText(steps[0])).toBeNull()
    await view.rerender(card(leg, { howToOpen: true }))
    expect(screen.queryByText(steps[0])).toBeNull()
    await fireEvent.press(screen.getByLabelText('How to do it, Leg Press'))
    expect(screen.getByText('Lock the pins.')).toBeTruthy()
  })

  it('stays open through the sets for someone who opened it', async () => {
    const view = await render(card(leg, { howToOpen: true }))
    await fireEvent.press(screen.getByText('Show every step'))
    await view.rerender(card(ticked(2), { howToOpen: true }))
    expect(screen.getByText('Lock the pins.')).toBeTruthy()
  })

  it('has nothing more to show for a single step', async () => {
    await render(card({ ...leg, exercise: { ...leg.exercise, instructions: ['Push.'] } }, { howToOpen: true }))
    expect(screen.getByText('Push.')).toBeTruthy()
    expect(screen.queryByText('Show every step')).toBeNull()
  })

  it('saves a note as it is typed, without the field losing focus', async () => {
    const onNotesChange = jest.fn()
    await render(card(leg, { onNotesChange }))
    await fireEvent.changeText(screen.getByLabelText('Notes, Leg Press'), 'seat 4')
    expect(onNotesChange).toHaveBeenLastCalledWith(0, 'seat 4')
  })

  it('draws no how-to for an exercise that came without steps', async () => {
    await render(card(exercise, { howToOpen: true }))
    expect(screen.queryByTestId('how-to')).toBeNull()
  })

  it('invites a weight on the next set only, and not on a floor exercise', async () => {
    const view = await render(card(leg))
    expect(screen.getAllByPlaceholderText('Add')).toHaveLength(1)
    await view.unmount()
    await render(card({ ...leg, exercise: { ...leg.exercise, equipment: 'body-only' } }))
    expect(screen.queryByPlaceholderText('Add')).toBeNull()
  })

  it('shows a timed target where the time goes', async () => {
    await render(card({ ...leg, exercise: { ...leg.exercise, tracking_type: 'time' }, sets: [{ ...leg.sets[0], target_reps: 0, target_duration: 20 }] }))
    expect(screen.getByPlaceholderText('0:20')).toBeTruthy()
  })

  it('guided: removing the exercise is in the menu, not one tap beside its name', async () => {
    const onRemoveExercise = jest.fn()
    const view = await render(card(leg, { onRemoveExercise, guided: true }))
    expect(screen.queryByLabelText('Remove exercise')).toBeNull()
    await fireEvent.press(screen.getByLabelText('More options'))
    await fireEvent.press(await screen.findByText('Remove exercise'))
    await waitFor(() => expect(onRemoveExercise).toHaveBeenCalledWith(0))
    await view.unmount()
    await render(card(leg))
    expect(screen.getByLabelText('Remove exercise')).toBeTruthy()
  })
})

describe('SupersetStatusToast', () => {
  it('lives in a polite status region and shows the message', async () => {
    await render(<SupersetStatusToast message="Bench done. Row is up, no rest." />)
    expect(screen.getByText('Bench done. Row is up, no rest.')).toBeTruthy()
    expect(screen.getByRole('status', { includeHiddenElements: true })).toBeTruthy()
  })
  it('renders nothing visible without one', async () => {
    await render(<SupersetStatusToast message={null} />)
    expect(screen.queryByText(/done/)).toBeNull()
  })
})

const noopFn = () => {}
const base = { target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0, completed: false }
const mk = (trackingType: string, sets: object[]) => ({
  exercise_id: 1,
  exercise: { id: 1, name: 'Running', muscle_group: 'quadriceps', tracking_type: trackingType },
  notes: '',
  sets: sets.map((s, i) => ({ set_number: i + 1, ...base, ...s })),
}) as unknown as ActiveSessionExercise

const typedCard = (ex: ActiveSessionExercise, wUnit = 'kg') => (
  <ActiveExerciseCard
    index={0} ex={ex} isActive isLast wUnit={wUnit} weightUnit={wUnit as 'kg'}
    onCardLayout={noopFn} onRemoveExercise={noopFn} onNotesChange={noopFn} onAddSet={noopFn} onRemoveSet={noopFn} onSetWarmup={noopFn} onSetRpe={noopFn}
    onUpdateSet={noopFn} onCompleteSet={noopFn} onJumpToExercise={noopFn} onRequestFinish={noopFn}
  />
)

describe('ActiveExerciseCard tracking types', () => {
  beforeEach(async () => { await i18n.changeLanguage('en') })


  it('ActiveExerciseCard shows pace for a distance and time set', async () => {
    await render(typedCard(mk('distance_time', [{ distance: 5000, duration: 1500 }, { distance: 0, duration: 600 }])))
    expect(screen.getByText('5:00 /km')).toBeTruthy()
    expect(screen.getAllByText(/\/km$/)).toHaveLength(1)
    expect(screen.getByText('Distance (km)')).toBeTruthy()
    expect(screen.getByText('Time')).toBeTruthy()
    expect(screen.queryByText('Reps')).toBeNull()
  })

  it('ActiveExerciseCard shows only time for a plank and weight and reps without a type', async () => {
    const view = await render(typedCard(mk('time', [{ duration: 60 }])))
    expect(screen.getByLabelText('Time, set 1, Running').props.value).toBe('1:00')
    expect(screen.queryByText('Reps')).toBeNull()
    await view.unmount()
    await render(typedCard(mk('', [{ actual_reps: 5 }])))
    expect(screen.getByText('Reps')).toBeTruthy()
    expect(screen.getByLabelText('Reps, set 1, Running').props.value).toBe('5')
  })

  it('ActiveExerciseCard marks a warm-up set', async () => {
    await render(typedCard(mk('weight_reps', [{ is_warmup: true }, {}])))
    expect(screen.getByLabelText('Warm-up 1')).toBeTruthy()
    expect(screen.getByText('1')).toBeTruthy()
  })

  it('ActiveExerciseCard uses short one-line headers on a narrow phone', async () => {
    const dims = jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 320, height: 640, scale: 1, fontScale: 1 })
    await render(typedCard(mk('distance_time', [{ distance: 5000, duration: 1500 }]), 'lb'))
    expect(screen.getByText('Dist (mi)')).toBeTruthy()
    expect(screen.queryByText('Distance (mi)')).toBeNull()
    dims.mockRestore()
  })

  it('ActiveExerciseCard keeps the weight header readable at 320 and lets a long title wrap to two lines', async () => {
    const dims = jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 320, height: 640, scale: 1, fontScale: 1 })
    const ex = mk('weight_reps', [{}])
    ex.exercise.name = 'Incline Dumbbell Bench Press With A Very Long Name'
    await render(typedCard(ex, 'lb'))
    expect(screen.getByText('Wt (lb)')).toBeTruthy()
    expect(screen.queryByText('lb')).toBeNull()
    expect(screen.getByText(ex.exercise.name).props.numberOfLines).toBe(2)
    dims.mockRestore()
  })

  it('ActiveExerciseCard shows the 0:00 format hint in an empty time cell', async () => {
    await render(typedCard(mk('distance_time', [{}])))
    expect(screen.getByLabelText('Time, set 1, Running').props.placeholder).toBe('0:00')
    expect(screen.getByLabelText('Time, set 1, Running').props.accessibilityHint).toMatch(/1:30/)
  })

  it('ActiveExerciseCard shows a finished set at full contrast, still not editable', async () => {
    await render(typedCard(mk('weight_reps', [{ actual_reps: 5, actual_weight: 50, completed: true }])))
    const reps = screen.getByLabelText('Reps, set 1, Running')
    expect(reps.props.editable).toBe(false)
    expect(String(reps.props.className ?? '')).not.toMatch(/opacity/)
  })
})

describe('ActiveExerciseCard set options', () => {
  const noop = () => {}
  const blank = { target_reps: 8, target_weight: 100, actual_reps: 0, actual_weight: 0 }
  const ex = {
    exercise_id: 1,
    exercise: { id: 1, name: 'Bench Press', muscle_group: 'chest' },
    notes: '',
    sets: [
      { set_number: 1, ...blank, completed: true, is_warmup: true },
      { set_number: 2, ...blank, completed: true, rpe: 8.5 },
      { set_number: 3, ...blank, completed: false },
    ],
  } as unknown as ActiveSessionExercise
  const card = (extra: object = {}) => (
    <ActiveExerciseCard
      index={0} ex={ex} isActive isLast wUnit="kg" weightUnit="kg"
      onCardLayout={noop} onRemoveExercise={noop} onNotesChange={noop} onAddSet={noop} onRemoveSet={noop}
      onSetWarmup={noop} onSetRpe={noop} onUpdateSet={noop} onCompleteSet={noop} onJumpToExercise={noop} onRequestFinish={noop}
      {...extra}
    />
  )

  it('numbers working sets skipping the warm-up, and counts only working sets', async () => {
    await i18n.changeLanguage('en')
    await render(card())
    expect(screen.getByText('W')).toBeTruthy()
    expect(screen.getByLabelText('Warm-up 1')).toBeTruthy()
    expect(screen.getByLabelText('Set 1')).toBeTruthy()
    expect(screen.getByLabelText('Set 2')).toBeTruthy()
    expect(screen.getByText('1/2 sets')).toBeTruthy()
  })

  it('names a set in lower case inside a sentence, in English and Spanish', async () => {
    await i18n.changeLanguage('en')
    await render(card())
    expect(screen.getByRole('button', { name: /^Complete warm-up 1, Bench Press$|^Completed warm-up 1, Bench Press$/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Complete(d)? set 2, Bench Press$/ })).toBeTruthy()
    await i18n.changeLanguage('es')
    await render(card())
    expect(screen.getByRole('button', { name: /^Completar serie 2, |^Completada: serie 2, / })).toBeTruthy()
    await i18n.changeLanguage('en')
  })

  it('has one options button per set, named for the set and exercise, and no bare remove X', async () => {
    await i18n.changeLanguage('en')
    await render(card())
    expect(screen.getByRole('button', { name: 'Warm-up 1 options, Bench Press' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Set 2 options, Bench Press' })).toBeTruthy()
    expect(screen.queryByLabelText('Remove set')).toBeNull()
  })

  it('shows the RPE under the row only when set', async () => {
    await i18n.changeLanguage('en')
    await render(card())
    expect(screen.getAllByText('RPE 8.5')).toHaveLength(1)
  })
})
