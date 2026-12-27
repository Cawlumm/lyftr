import AsyncStorage from '@react-native-async-storage/async-storage'
import { entranceEnded, entranceMayPlay, entranceStarted } from './entranceGuard'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

beforeEach(() => AsyncStorage.clear())

it('plays every time it came to its end the time before', async () => {
  for (let i = 0; i < 4; i++) {
    expect(await entranceMayPlay()).toBe(true)
    await entranceStarted()
    await entranceEnded()
  }
})

it('one start that never ended is forgiven, two in a row are not', async () => {
  await entranceStarted()
  expect(await entranceMayPlay()).toBe(true)
  await entranceStarted()
  expect(await entranceMayPlay()).toBe(false)
})

it('stays away when it cannot tell', async () => {
  jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('no'))
  expect(await entranceMayPlay()).toBe(false)
})
