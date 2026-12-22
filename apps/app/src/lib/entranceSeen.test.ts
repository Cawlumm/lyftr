import AsyncStorage from '@react-native-async-storage/async-storage'
import { renderHook } from '@testing-library/react-native'
import { readEntranceSeen, useEntranceSeenWhenSignedIn } from './entranceSeen'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

beforeEach(() => AsyncStorage.clear())

it('is not seen on a new device, and signing in makes it seen for good', async () => {
  const hook = await renderHook((signedIn: boolean) => useEntranceSeenWhenSignedIn(signedIn), { initialProps: false })
  expect(await readEntranceSeen()).toBe(false)
  await hook.rerender(true)
  await hook.rerender(false)
  expect(await readEntranceSeen()).toBe(true)
})

it('counts as seen when it cannot be read', async () => {
  jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('no'))
  expect(await readEntranceSeen()).toBe(true)
})
