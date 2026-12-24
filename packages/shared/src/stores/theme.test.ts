import { createThemeStore } from './theme'
import type { StorageAdapter } from '../storage'

const memory = (stored: Record<string, string> = {}): StorageAdapter => ({
  get: async (k) => stored[k] ?? null,
  set: async (k, v) => { stored[k] = v },
  remove: async (k) => { delete stored[k] },
})

describe('theme as the phone', () => {
  it('draws what the device is set to, and follows it', async () => {
    const store = createThemeStore(memory())
    store.getState().setDevice('dark')
    await store.getState().hydrate()
    expect(store.getState().mode).toBe('light')

    await store.getState().setMode('system')
    expect(store.getState()).toMatchObject({ choice: 'system', mode: 'dark' })
    store.getState().setDevice('light')
    expect(store.getState().mode).toBe('light')
  })

  it('a picked look stays when the device changes, and the choice survives a restart', async () => {
    const kept: Record<string, string> = {}
    const first = createThemeStore(memory(kept))
    await first.getState().setMode('dark')
    first.getState().setDevice('light')
    expect(first.getState().mode).toBe('dark')
    await first.getState().setMode('system')

    const next = createThemeStore(memory(kept))
    await next.getState().hydrate()
    expect(next.getState().choice).toBe('system')
  })
})
