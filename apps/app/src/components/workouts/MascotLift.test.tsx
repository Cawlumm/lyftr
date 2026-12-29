import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { frameUp } from './MascotLift'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const have = (...frames: number[]) => frames.reduce((mask, i) => mask | (1 << i), 0)

describe('frameUp', () => {
  it('is the wanted picture once it has loaded', () => {
    expect(frameUp(3, have(0, 1, 2, 3))).toBe(3)
  })

  it('is the latest loaded one before it otherwise, never one after it', () => {
    expect(frameUp(5, have(0, 2, 9))).toBe(2)
    expect(frameUp(23, have(0))).toBe(0)
  })

  it('stays on the first while nothing has loaded', () => {
    expect(frameUp(4, 0)).toBe(0)
  })
})
