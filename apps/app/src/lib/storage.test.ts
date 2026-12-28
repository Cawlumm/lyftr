// An iPhone's key store as expo-secure-store 58 drives it: an item is found by its key whatever its
// accessibility, writing over it updates it in place, and `whenUnlocked` cannot be read while locked.
const mockItems = new Map<string, { value: string; access: string }>()
const mockPhone = { locked: false }
const mockRefused = () => new Error('User interaction is not allowed')
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'afterFirstUnlockThisDeviceOnly',
  getItemAsync: async (key: string) => {
    const item = mockItems.get(key)
    if (item && mockPhone.locked && item.access === 'whenUnlocked') throw mockRefused()
    return item?.value ?? null
  },
  setItemAsync: async (key: string, value: string, options?: { keychainAccessible?: string }) => {
    const held = mockItems.get(key)
    if (held && mockPhone.locked && held.access === 'whenUnlocked') throw mockRefused()
    mockItems.set(key, { value, access: options?.keychainAccessible ?? held?.access ?? 'whenUnlocked' })
  },
  deleteItemAsync: async (key: string) => { mockItems.delete(key) },
}))
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

const SESSION = ['access_token', 'refresh_token', 'user', 'phone_access_token', 'phone_refresh_token']
const fresh = () => {
  jest.resetModules()
  return (require('./storage') as typeof import('./storage')).storage
}
const earlierInstall = () => {
  mockPhone.locked = false
  mockItems.clear()
  for (const key of SESSION) mockItems.set(key, { value: `value of ${key}`, access: 'whenUnlocked' })
}
beforeEach(earlierInstall)

it('a secret can be read while the phone is locked, and stays on this phone', async () => {
  mockItems.clear()
  await fresh().set('refresh_token', 'r1')
  expect(mockItems.get('refresh_token')).toEqual({ value: 'r1', access: 'afterFirstUnlockThisDeviceOnly' })
})

it('the first read moves every secret stored before, and keeps each value', async () => {
  const storage = fresh()
  expect(await storage.get('access_token')).toBe('value of access_token')
  expect([...mockItems]).toEqual(SESSION.map((key) => [key, { value: `value of ${key}`, access: 'afterFirstUnlockThisDeviceOnly' }]))
  mockPhone.locked = true
  expect(await fresh().get('phone_refresh_token')).toBe('value of phone_refresh_token')
})

it('a token written while the move is on its way is not put back', async () => {
  const storage = fresh()
  const read = storage.get('access_token')
  const written = storage.set('refresh_token', 'rotated')
  await Promise.all([read, written])
  expect(await storage.get('refresh_token')).toBe('rotated')
})

it('locked before the move: the read says so, and the next one moves', async () => {
  const storage = fresh()
  mockPhone.locked = true
  await expect(storage.get('access_token')).rejects.toThrow()
  mockPhone.locked = false
  expect(await storage.get('access_token')).toBe('value of access_token')
  expect(mockItems.get('refresh_token')?.access).toBe('afterFirstUnlockThisDeviceOnly')
})
