import { Keyboard, Platform, TextInput } from 'react-native'
import { act, render } from '@testing-library/react-native'
import { BLUR_DELAY_MS, useBlurOnKeyboardHide, useKeyboardUp } from './KeyboardAvoid'

function Probe({ onUp }: { onUp: (up: boolean) => void }) {
  onUp(useKeyboardUp())
  useBlurOnKeyboardHide()
  return null
}

let handlers: Record<string, Array<() => void>> = {}
const fire = async (event: string) => { await act(async () => { (handlers[event] ?? []).forEach((fn) => fn()) }) }

describe('useKeyboardUp', () => {
  beforeEach(() => {
    handlers = {}
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, fn: () => void) => {
      (handlers[event] ??= []).push(fn)
      return { remove: jest.fn() }
    }) as never)
  })

  const original = Platform.OS
  afterEach(() => { Platform.OS = original; jest.restoreAllMocks(); jest.useRealTimers() })

  it('on Android tracks the keyboard and blurs the focused field when it stays hidden', async () => {
    jest.useFakeTimers()
    Platform.OS = 'android'
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false)
    const blur = jest.fn()
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({ blur } as never)
    const seen: boolean[] = []
    await render(<Probe onUp={(u) => seen.push(u)} />)
    await fire('keyboardDidShow')
    expect(seen[seen.length - 1]).toBe(true)
    expect(blur).not.toHaveBeenCalled()
    await fire('keyboardDidHide')
    expect(seen[seen.length - 1]).toBe(false)
    expect(blur).not.toHaveBeenCalled()
    act(() => { jest.advanceTimersByTime(BLUR_DELAY_MS) })
    expect(blur).toHaveBeenCalledTimes(1)
  })

  it('on Android leaves the field alone when the keyboard comes straight back (field-to-field hop)', async () => {
    jest.useFakeTimers()
    Platform.OS = 'android'
    const visible = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false)
    const blur = jest.fn()
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({ blur } as never)
    await render(<Probe onUp={() => {}} />)
    await fire('keyboardDidHide')
    visible.mockReturnValue(true)
    await fire('keyboardDidShow')
    act(() => { jest.advanceTimersByTime(BLUR_DELAY_MS) })
    expect(blur).not.toHaveBeenCalled()
  })

  it('on iOS leaves focus to the Done bar', async () => {
    Platform.OS = 'ios'
    const blur = jest.fn()
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({ blur } as never)
    await render(<Probe onUp={() => {}} />)
    await fire('keyboardWillHide')
    expect(blur).not.toHaveBeenCalled()
  })
})
