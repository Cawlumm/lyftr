import { renderHook } from '@testing-library/react-native'
import { BackHandler, Platform } from 'react-native'
import { useHardwareBack } from './useHardwareBack'

describe('useHardwareBack', () => {
  const os = Platform.OS
  const remove = jest.fn()
  let add: jest.SpyInstance
  beforeEach(() => {
    remove.mockClear()
    add = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove })
  })
  afterEach(() => {
    Platform.OS = os
    add.mockRestore()
  })

  it('takes the press on Android and lets go when the step has no Back', async () => {
    Platform.OS = 'android'
    const onBack = jest.fn()
    const view = await renderHook(({ cb }: { cb?: () => void }) => useHardwareBack(cb), { initialProps: { cb: onBack } as { cb?: () => void } })
    expect(add.mock.calls[0][1]()).toBe(true)
    expect(onBack).toHaveBeenCalledTimes(1)
    await view.rerender({})
    expect(remove).toHaveBeenCalledTimes(1)
    expect(add).toHaveBeenCalledTimes(1)
  })

  it('never touches BackHandler on the web', async () => {
    Platform.OS = 'web'
    await renderHook(() => useHardwareBack(jest.fn()))
    expect(add).not.toHaveBeenCalled()
  })
})
