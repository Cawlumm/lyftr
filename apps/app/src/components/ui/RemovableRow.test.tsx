import { act, renderHook } from '@testing-library/react-native'
import { useRemoval } from './RemovableRow'

jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: false, base: 180 }) }))

describe('useRemoval', () => {
  it('marks the row as leaving, then removes it', async () => {
    const remove = jest.fn()
    const { result } = await renderHook(() => useRemoval(remove))
    await act(async () => { result.current.begin(7) })
    expect(remove).toHaveBeenCalledWith(7)
    expect(result.current.leaving).toBeNull()
  })
})
