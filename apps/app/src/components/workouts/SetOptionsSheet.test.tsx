import { Platform, TextInput } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { SHEET_CLOSE_MAX_MS } from '../ui/Sheet'
import { RpeChips } from './RpeChips'
import { SetOptionsButton, SetOptionsSheet } from './SetOptionsSheet'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native/Libraries/Modal/Modal', () => ({
  __esModule: true,
  default: (p: { visible?: boolean; children?: unknown }) => (p.visible ? p.children : null),
}))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

beforeEach(async () => { await i18n.changeLanguage('en') })

describe('RpeChips', () => {
  it('offers 6 to 10 as a radio group and marks the chosen one', async () => {
    await render(<RpeChips value={8.5} onChange={() => {}} />)
    expect(screen.getByLabelText('RPE').props.accessibilityRole).toBe('radiogroup')
    expect(screen.getAllByRole('radio')).toHaveLength(9)
    expect(screen.getByRole('radio', { name: 'RPE 8.5' }).props.accessibilityState).toMatchObject({ checked: true })
    expect(screen.getByRole('radio', { name: 'RPE 8' }).props.accessibilityState).toMatchObject({ checked: false })
  })

  it('selects a chip, and tapping the chosen one clears it', async () => {
    const onChange = jest.fn()
    await render(<RpeChips value={8} onChange={onChange} />)
    await fireEvent.press(screen.getByRole('radio', { name: 'RPE 9' }))
    expect(onChange).toHaveBeenLastCalledWith(9)
    await fireEvent.press(screen.getByRole('radio', { name: 'RPE 8' }))
    expect(onChange).toHaveBeenLastCalledWith(undefined)
  })

  it('shows an imported value outside 6 to 10 as one extra chosen chip in front', async () => {
    await render(<RpeChips value={4} onChange={() => {}} />)
    const chips = screen.getAllByRole('radio')
    expect(chips).toHaveLength(10)
    expect(chips[0].props.accessibilityLabel).toBe('RPE 4')
    expect(chips[0].props.accessibilityState).toMatchObject({ checked: true })
  })

  it('treats 0 as unset', async () => {
    await render(<RpeChips value={0} onChange={() => {}} />)
    expect(screen.getAllByRole('radio')).toHaveLength(9)
  })
})

const base = { setLabel: 'Set 2', exerciseName: 'Bench Press', isWarmup: false, rpe: undefined as number | undefined }

describe('SetOptionsSheet', () => {
  it('names the exercise and the set, and applies a warm-up change at once', async () => {
    const onWarmupChange = jest.fn()
    await render(<SetOptionsSheet open onClose={() => {}} {...base} onWarmupChange={onWarmupChange} onRpeChange={() => {}} />)
    expect(screen.getByText('Bench Press')).toBeTruthy()
    expect(screen.getByText('Set 2')).toBeTruthy()
    await fireEvent(screen.getByLabelText('Warm-up set'), 'valueChange', true)
    expect(onWarmupChange).toHaveBeenCalledWith(true)
  })

  it('shows Clear only once an RPE is set, and Clear unsets it', async () => {
    const onRpeChange = jest.fn()
    const view = await render(<SetOptionsSheet open onClose={() => {}} {...base} onWarmupChange={() => {}} onRpeChange={onRpeChange} />)
    expect(screen.queryByText('Clear')).toBeNull()
    await view.rerender(<SetOptionsSheet open onClose={() => {}} {...base} rpe={8} onWarmupChange={() => {}} onRpeChange={onRpeChange} />)
    await fireEvent.press(screen.getByText('Clear'))
    expect(onRpeChange).toHaveBeenCalledWith(undefined)
  })

  it('has no Remove row without onRemove', async () => {
    await render(<SetOptionsSheet open onClose={() => {}} {...base} onWarmupChange={() => {}} onRpeChange={() => {}} />)
    expect(screen.queryByText('Remove set')).toBeNull()
    expect(screen.getByText('Done')).toBeTruthy()
  })
})

describe('SetOptionsButton', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())
  const props = { ...base, onWarmupChange: () => {}, onRpeChange: () => {} }

  it('is a labelled button that opens the sheet', async () => {
    await render(<SetOptionsButton variant="icon" {...props} />)
    const button = screen.getByRole('button', { name: 'Set 2 options, Bench Press' })
    expect(screen.queryByText('Done')).toBeNull()
    await fireEvent.press(button)
    expect(screen.getByText('Done')).toBeTruthy()
  })

  describe('the focused field', () => {
    const original = Platform.OS
    afterEach(() => { Platform.OS = original; jest.restoreAllMocks() })

    it('is blurred on open on Android, so closing the modal has nothing to hand focus back to', async () => {
      Platform.OS = 'android'
      const blur = jest.fn()
      jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({ blur } as never)
      await render(<SetOptionsButton variant="icon" {...props} />)
      await fireEvent.press(screen.getByRole('button', { name: 'Set 2 options, Bench Press' }))
      expect(blur).toHaveBeenCalledTimes(1)
    })

    it('is left alone on web, where the sheet returns focus to the opener', async () => {
      Platform.OS = 'web'
      const blur = jest.fn()
      jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({ blur } as never)
      await render(<SetOptionsButton variant="icon" {...props} />)
      await fireEvent.press(screen.getByRole('button', { name: 'Set 2 options, Bench Press' }))
      expect(blur).not.toHaveBeenCalled()
    })
  })

  it('removes only after the sheet has closed', async () => {
    const onRemove = jest.fn()
    await render(<SetOptionsButton variant="icon" {...props} onRemove={onRemove} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Set 2 options, Bench Press' }))
    await fireEvent.press(screen.getByText('Remove set'))
    expect(onRemove).not.toHaveBeenCalled()
    await act(() => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS + 50) })
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it('the text variant echoes the set state', async () => {
    await render(<SetOptionsButton variant="text" {...props} isWarmup rpe={8} />)
    expect(screen.getByText('Warm-up set · RPE 8')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Set 2 options, Bench Press, Warm-up set · RPE 8' })).toBeTruthy()
  })

  it('the text variant says "Set options" for a plain set', async () => {
    await render(<SetOptionsButton variant="text" {...props} />)
    expect(screen.getByText('Set options')).toBeTruthy()
  })
})

describe('RpeChips on web', () => {
  const os = Platform.OS
  beforeEach(() => { Platform.OS = 'web' })
  afterEach(() => { Platform.OS = os })

  it('is one Tab stop and the arrow keys move and choose', async () => {
    const onChange = jest.fn()
    await render(<RpeChips value={8} onChange={onChange} />)
    const chips = screen.getAllByRole('radio')
    expect(chips.filter((c) => c.props.tabIndex === 0)).toHaveLength(1)
    expect(screen.getByRole('radio', { name: 'RPE 8' }).props.tabIndex).toBe(0)
    await fireEvent(screen.getByRole('radio', { name: 'RPE 8' }), 'keyDown', { key: 'ArrowRight', preventDefault: () => {} })
    expect(onChange).toHaveBeenLastCalledWith(8.5)
    await fireEvent(screen.getByRole('radio', { name: 'RPE 8' }), 'keyDown', { key: 'ArrowLeft', preventDefault: () => {} })
    expect(onChange).toHaveBeenLastCalledWith(7.5)
  })
})
