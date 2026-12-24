import { createSettingsStore } from './settings'

const make = (init: Record<string, string>) => {
  const m = new Map(Object.entries(init))
  const storage = { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v) }, remove: async (k: string) => { m.delete(k) } }
  return { m, store: createSettingsStore({ settingsAPI: {} } as never, storage) }
}

describe('what a workout shows', () => {
  it.each([[{}, 'gym'], [{ lyftr_workout_layout: 'gym' }, 'gym'], [{ lyftr_workout_layout: 'list' }, 'list']])(
    'with %j stored: %s', async (stored, shown) => {
      const { store, m } = make(stored as Record<string, string>)
      await store.getState().hydratePrefs()
      expect(store.getState().settings.workout_layout).toBe(shown)
      // Reading stores nothing: a stored value is always someone's own tap.
      expect(m.size).toBe(Object.keys(stored).length)
    })
})
