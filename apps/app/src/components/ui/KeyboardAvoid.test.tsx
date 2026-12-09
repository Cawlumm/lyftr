import { Keyboard, Platform } from 'react-native'
import { act, render } from '@testing-library/react-native'
import { useKeyboardUp } from './KeyboardAvoid'

function Probe({ onUp }: { onUp: (up: boolean) => void }) {
  onUp(useKeyboardUp())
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
  afterEach(() => { Platform.OS = original; jest.restoreAllMocks() })

  it('on Android follows the did-show and did-hide events', async () => {
    Platform.OS = 'android'
    const seen: boolean[] = []
    await render(<Probe onUp={(u) => seen.push(u)} />)
    await fire('keyboardDidShow')
    expect(seen[seen.length - 1]).toBe(true)
    await fire('keyboardDidHide')
    expect(seen[seen.length - 1]).toBe(false)
  })

  it('on iOS follows the will-show and will-hide events, so a footer moves with the keyboard', async () => {
    Platform.OS = 'ios'
    const seen: boolean[] = []
    await render(<Probe onUp={(u) => seen.push(u)} />)
    await fire('keyboardWillShow')
    expect(seen[seen.length - 1]).toBe(true)
    await fire('keyboardWillHide')
    expect(seen[seen.length - 1]).toBe(false)
  })
})
