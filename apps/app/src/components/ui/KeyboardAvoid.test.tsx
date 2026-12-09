import { Keyboard, Platform, TextInput } from 'react-native'
import { act, render } from '@testing-library/react-native'
import { useKeyboardUp } from './KeyboardAvoid'

function Probe({ onUp }: { onUp: (up: boolean) => void }) {
  onUp(useKeyboardUp())
  return null
}

const handlers: Record<string, () => void> = {}
const fire = async (event: string) => { await act(async () => { handlers[event]?.() }) }

describe('useKeyboardUp', () => {
  beforeEach(() => {
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, fn: () => void) => {
      handlers[event] = fn
      return { remove: jest.fn() }
    }) as never)
  })

  const original = Platform.OS
  afterEach(() => { Platform.OS = original; jest.restoreAllMocks() })

  it('on Android tracks the keyboard and blurs the focused field when it hides', async () => {
    Platform.OS = 'android'
    const blur = jest.fn()
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({ blur } as never)
    const seen: boolean[] = []
    await render(<Probe onUp={(u) => seen.push(u)} />)
    await fire('keyboardDidShow')
    expect(seen[seen.length - 1]).toBe(true)
    expect(blur).not.toHaveBeenCalled()
    await fire('keyboardDidHide')
    expect(seen[seen.length - 1]).toBe(false)
    expect(blur).toHaveBeenCalledTimes(1)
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
