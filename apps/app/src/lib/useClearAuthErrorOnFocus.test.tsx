import { useState } from 'react'
import { Text } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { useClearAuthErrorOnFocus } from './useClearAuthErrorOnFocus'

const mockClear = jest.fn()
let mockFocusCbs: Array<() => void> = []
jest.mock('expo-router', () => ({
  useFocusEffect: (cb: () => void) => {
    const { useEffect: use } = require('react')
    use(() => { mockFocusCbs.push(cb); cb() }, [cb])
  },
}))
jest.mock('./lyftr', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ clearError: mockClear }),
}))

function Screen() {
  const [local, setLocal] = useState<string | null>('bad email')
  useClearAuthErrorOnFocus(setLocal)
  return <Text onPress={() => setLocal('bad email')}>{local ?? 'clean'}</Text>
}

beforeEach(() => { mockClear.mockReset(); mockFocusCbs = [] })

describe('useClearAuthErrorOnFocus', () => {
  it('clears the store error and the screen\'s own error when it gains focus', async () => {
    await render(<Screen />)
    expect(mockClear).toHaveBeenCalledTimes(1)
    expect(screen.getByText('clean')).toBeTruthy()
  })

  it('does not clear again on a re-render, only when focus is regained', async () => {
    await render(<Screen />)
    await fireEvent.press(screen.getByText('clean'))
    expect(screen.getByText('bad email')).toBeTruthy()
    expect(mockClear).toHaveBeenCalledTimes(1)

    await act(async () => { mockFocusCbs[0]() })
    expect(mockClear).toHaveBeenCalledTimes(2)
    expect(screen.getByText('clean')).toBeTruthy()
  })
})
