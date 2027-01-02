// For tests: an account on the hosted service with the limits, and a store that has said "not Pro".
import { useAuthStore, useServerStore } from '../lib/lyftr'
import { refreshShop, useShop } from '../shop'
import { FAKE_DELAY, fakeRecord, resetFake, setFake } from '../shop/fake'
import { useUses } from '../shop/free'
import { resetTrySettings, TRY_LIMITS, setTrySettings } from '../shop/trySettings'

export async function freeAccount(): Promise<void> {
  FAKE_DELAY.ms = 0
  await resetFake()
  await resetTrySettings()
  await setTrySettings({ limits: TRY_LIMITS })
  useShop.setState({ owner: null, kept: null, waiting: false })
  useUses.setState({ account: null, uses: null })
  useServerStore.setState({ serverUrl: 'phone' })
  useAuthStore.setState({ user: { id: 1 } as never, isAuthenticated: true })
  await refreshShop()
}

/** Where no free limit may show, each made from `freeAccount`. */
export const UNLIMITED: [string, () => Promise<unknown>][] = [
  ['Pro', () => setFake({ holds: fakeRecord('once') }).then(refreshShop)],
  ['a server of one\'s own', async () => useServerStore.setState({ serverUrl: 'https://own.example' })],
  ['no answer from the store', () => setFake({ next: 'silent' }).then(() => useShop.setState({ kept: null }))],
  ['a closed shop', () => setTrySettings({ closed: true })],
]
