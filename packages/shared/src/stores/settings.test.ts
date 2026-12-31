import { createSettingsStore, chosenTargets } from './settings'
import { createMemoryStorage } from '../testing/memoryStorage'
import type { LyftrClient } from '../client'
import type { UserSettings } from '../types'

const serverSettings = (over: Partial<UserSettings> = {}): UserSettings => ({
  user_id: 1,
  weight_unit: 'lbs',
  distance_unit: 'mi',
  calorie_target: 2000,
  protein_target: 150,
  carb_target: 250,
  fat_target: 65,
  workout_layout: 'list',
  rest_enabled: true,
  rest_seconds_default: 90,
  timezone: 'UTC',
  ...over,
})

// Records what updateSettings was called with so a test can assert the PATCH did or
// did not happen, and can control when it resolves.
function fakeClient(stored: UserSettings, opts: { fail?: boolean; defer?: boolean } = {}) {
  const calls: Partial<UserSettings>[] = []
  let release: (() => void) | undefined
  const gate = opts.defer ? new Promise<void>((r) => { release = r }) : Promise.resolve()

  const client = {
    userAPI: {
      getSettings: async () => stored,
      updateSettings: async (patch: Partial<UserSettings>) => {
        calls.push(patch)
        await gate
        if (opts.fail) throw new Error('network')
        return { ...stored, ...patch }
      },
    },
  } as unknown as LyftrClient

  return { client, calls, release: () => release?.() }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('settings store — timezone sync', () => {
  it('pushes the device zone up when it differs from the stored one', async () => {
    const { client, calls } = fakeClient(serverSettings({ timezone: 'UTC' }))
    const store = createSettingsStore(client, createMemoryStorage(), () => 'America/New_York')

    await store.getState().fetch()
    await flush()

    expect(calls).toEqual([{ timezone: 'America/New_York' }])
    expect(store.getState().settings.timezone).toBe('America/New_York')
  })

  it('does not PATCH when the stored zone already matches', async () => {
    const { client, calls } = fakeClient(serverSettings({ timezone: 'America/New_York' }))
    const store = createSettingsStore(client, createMemoryStorage(), () => 'America/New_York')

    await store.getState().fetch()
    await flush()

    expect(calls).toEqual([])
  })

  it('sends nothing when the platform cannot resolve a zone', async () => {
    // Hermes does not expose the device zone to JS, so mobile's detector can return
    // null. That must leave the server's value alone rather than writing a guess.
    const { client, calls } = fakeClient(serverSettings({ timezone: 'Europe/Berlin' }))
    const store = createSettingsStore(client, createMemoryStorage(), () => null)

    await store.getState().fetch()
    await flush()

    expect(calls).toEqual([])
    expect(store.getState().settings.timezone).toBe('Europe/Berlin')
  })

  it('sends nothing when no detector is injected at all', async () => {
    const { client, calls } = fakeClient(serverSettings())
    const store = createSettingsStore(client, createMemoryStorage())

    await store.getState().fetch()
    await flush()

    expect(calls).toEqual([])
  })

  it('survives a detector that throws', async () => {
    const { client, calls } = fakeClient(serverSettings())
    const store = createSettingsStore(client, createMemoryStorage(), () => {
      throw new Error('no Intl')
    })

    await expect(store.getState().fetch()).resolves.toBeUndefined()
    await flush()
    expect(calls).toEqual([])
    expect(store.getState().loaded).toBe(true)
  })

  it('swallows a failed PATCH and keeps the settings it already loaded', async () => {
    const { client } = fakeClient(serverSettings({ timezone: 'UTC', calorie_target: 2222 }), { fail: true })
    const store = createSettingsStore(client, createMemoryStorage(), () => 'America/New_York')

    await store.getState().fetch()
    await flush()

    expect(store.getState().loaded).toBe(true)
    expect(store.getState().settings.calorie_target).toBe(2222)
  })

  it('marks settings loaded without waiting for the timezone PATCH', async () => {
    // The sync is a background nicety. Awaiting it would hold every settings-gated
    // screen on its loading state behind a stalled write.
    const { client, release } = fakeClient(serverSettings({ timezone: 'UTC' }), { defer: true })
    const store = createSettingsStore(client, createMemoryStorage(), () => 'America/New_York')

    await store.getState().fetch()
    expect(store.getState().loaded).toBe(true)

    release()
    await flush()
    expect(store.getState().settings.timezone).toBe('America/New_York')
  })

  it('does not clobber a settings change made while the PATCH was in flight', async () => {
    // The PATCH response carries the pre-edit values for every other field, so
    // writing it wholesale would silently revert the user's edit.
    const { client, release } = fakeClient(serverSettings({ timezone: 'UTC', weight_unit: 'lbs' }), { defer: true })
    const store = createSettingsStore(client, createMemoryStorage(), () => 'America/New_York')

    await store.getState().fetch()
    store.setState((s) => ({ settings: { ...s.settings, weight_unit: 'kg' } }))

    release()
    await flush()

    expect(store.getState().settings.weight_unit).toBe('kg')
    expect(store.getState().settings.timezone).toBe('America/New_York')
  })
})

describe('settings store — reset keeps device prefs', () => {
  // The three client-only prefs live under their own storage keys and belong to the
  // device, not the account. Sign-out clears the auth tokens, not those keys, and
  // hydratePrefs() only runs once at startup — so if reset() dropped them the store
  // would claim 'list' while storage still said 'gym', with nothing to correct it
  // until the next settings fetch returned.
  const prefStorage = () => {
    const s = createMemoryStorage()
    s.set('lyftr_workout_layout', 'gym')
    s.set('lyftr_rest_enabled', 'false')
    s.set('lyftr_rest_seconds', '120')
    return s
  }

  it('preserves workout_layout, rest_enabled and rest_seconds_default', async () => {
    const { client } = fakeClient(serverSettings())
    const store = createSettingsStore(client, prefStorage())

    await store.getState().hydratePrefs()
    expect(store.getState().settings.workout_layout).toBe('gym')

    store.getState().reset()

    expect(store.getState().settings.workout_layout).toBe('gym')
    expect(store.getState().settings.rest_enabled).toBe(false)
    expect(store.getState().settings.rest_seconds_default).toBe(120)
  })

  it('still clears the server-owned settings and the loaded flag', async () => {
    const { client } = fakeClient(serverSettings({ weight_unit: 'kg', calorie_target: 3100 }))
    const store = createSettingsStore(client, prefStorage())

    await store.getState().fetch()
    expect(store.getState().settings.calorie_target).toBe(3100)
    expect(store.getState().loaded).toBe(true)

    store.getState().reset()

    expect(store.getState().settings.weight_unit).toBe('lbs')
    expect(store.getState().settings.calorie_target).toBe(2000)
    expect(store.getState().loaded).toBe(false)
    // ...but not the device prefs.
    expect(store.getState().settings.workout_layout).toBe('gym')
  })
})

describe('settings store — a write that fails', () => {
  // The optimistic set is the point of the store, and it was also the bug: on a failed
  // PUT the app went on showing a unit the server had refused, and the next launch read
  // the real value back and flipped it, with nothing ever having said why.
  it('rolls its own optimistic patch back', async () => {
    const { client } = fakeClient(serverSettings({ weight_unit: 'lbs' }), { fail: true })
    const store = createSettingsStore(client, createMemoryStorage())

    await store.getState().fetch()
    expect(store.getState().settings.weight_unit).toBe('lbs')

    await expect(store.getState().update({ weight_unit: 'kg' })).rejects.toThrow('network')

    expect(store.getState().settings.weight_unit).toBe('lbs')
  })

  it('rethrows, because rolling back is not the same as telling the user', async () => {
    const { client } = fakeClient(serverSettings(), { fail: true })
    const store = createSettingsStore(client, createMemoryStorage())
    await store.getState().fetch()

    await expect(store.getState().update({ calorie_target: 3000 })).rejects.toBeInstanceOf(Error)
  })

  it('shows the new value while the write is still in flight', async () => {
    const { client, release } = fakeClient(serverSettings({ weight_unit: 'lbs' }), { fail: true, defer: true })
    const store = createSettingsStore(client, createMemoryStorage())
    await store.getState().fetch()

    const pending = store.getState().update({ weight_unit: 'kg' }).catch(() => {})
    expect(store.getState().settings.weight_unit).toBe('kg')

    release()
    await pending
    expect(store.getState().settings.weight_unit).toBe('lbs')
  })

  it('restores only the keys the failed patch touched', async () => {
    const { client } = fakeClient(serverSettings({ calorie_target: 2000 }), { fail: true })
    const store = createSettingsStore(client, createMemoryStorage())
    await store.getState().fetch()

    await expect(store.getState().update({ calorie_target: 3000 })).rejects.toThrow()

    expect(store.getState().settings.calorie_target).toBe(2000)
    // Untouched by the patch, so untouched by the rollback.
    expect(store.getState().settings.protein_target).toBe(150)
  })
})

describe('settings store — saves that overlap', () => {
  // Answers each save when the test says so, and keeps what a server would hold: one field at a time.
  function slowServer(over: Partial<UserSettings> = {}) {
    let row = serverSettings(over)
    const waiting: { patch: Partial<UserSettings>; settle: (fail?: boolean) => Promise<void> }[] = []
    const client = {
      userAPI: {
        getSettings: async () => row,
        updateSettings: (patch: Partial<UserSettings>) =>
          new Promise<UserSettings>((resolve, reject) => {
            let answer: UserSettings | null = null
            waiting.push({
              patch,
              settle: async (fail) => {
                if (fail) reject(new Error('network'))
                else {
                  const { onboarding_done, ...fields } = patch as Partial<UserSettings> & { onboarding_done?: boolean }
                  row = { ...row, ...fields, ...(onboarding_done ? { onboarded_at: '2026-01-01T00:00:00Z' } : {}) }
                  answer = answer ?? row
                  resolve(answer)
                }
                await flush()
              },
            })
          }),
      },
    } as unknown as LyftrClient
    return { client, waiting, row: () => row }
  }
  const loadedStore = async (client: LyftrClient) => {
    const store = createSettingsStore(client, createMemoryStorage())
    await store.getState().fetch()
    return store
  }

  it('kg, then lb with the first answer late: lb stays, here and on the server', async () => {
    const { client, waiting, row } = slowServer({ weight_unit: 'lbs' })
    const store = await loadedStore(client)
    const first = store.getState().update({ weight_unit: 'kg' })
    const second = store.getState().update({ weight_unit: 'lbs' })
    // The same field is not sent twice at once, or the server could end on the older one.
    expect(waiting).toHaveLength(1)
    await waiting[0].settle()
    expect(store.getState().settings.weight_unit).toBe('lbs')
    expect(waiting).toHaveLength(2)
    await waiting[1].settle()
    await Promise.all([first, second])
    expect(store.getState().settings.weight_unit).toBe('lbs')
    expect(row().weight_unit).toBe('lbs')
  })

  it('an older answer does not undo another field saved since, and neither waits for the other', async () => {
    const { client, waiting } = slowServer({ calorie_target: 2000 })
    const store = await loadedStore(client)
    const unit = store.getState().update({ weight_unit: 'kg' })
    const target = store.getState().update({ calorie_target: 2500 })
    expect(waiting).toHaveLength(2)
    // The unit's answer was written before the target reached the server.
    await waiting[0].settle()
    expect(store.getState().settings.calorie_target).toBe(2500)
    await waiting[1].settle()
    await Promise.all([unit, target])
    expect(store.getState().settings).toMatchObject({ weight_unit: 'kg', calorie_target: 2500 })
  })

  it('a failed older save leaves the newer value, and a failed newer one goes back to what the server holds', async () => {
    const { client, waiting } = slowServer({ calorie_target: 2000 })
    const store = await loadedStore(client)
    const first = store.getState().update({ calorie_target: 2200 }).catch(() => 'failed')
    const second = store.getState().update({ calorie_target: 2500 }).catch(() => 'failed')
    await waiting[0].settle(true)
    expect(await first).toBe('failed')
    expect(store.getState().settings.calorie_target).toBe(2500)
    await waiting[1].settle(true)
    expect(await second).toBe('failed')
    expect(store.getState().settings.calorie_target).toBe(2000)
  })

  it('an answer that left before onboarding finished does not reopen it', async () => {
    const { client, waiting } = slowServer({ onboarded_at: null })
    const store = await loadedStore(client)
    const unit = store.getState().update({ weight_unit: 'kg' })
    const done = store.getState().update({ goal: 'build_muscle', onboarding_done: true })
    await waiting[1].settle()
    await waiting[0].settle()
    await Promise.all([unit, done])
    expect(store.getState().settings.onboarded_at).toBe('2026-01-01T00:00:00Z')
  })

  it('an answer for the account that signed out changes nothing for the next, and its queued save is not sent', async () => {
    const { client, waiting } = slowServer({ weight_unit: 'lbs' })
    const store = await loadedStore(client)
    const first = store.getState().update({ weight_unit: 'kg' })
    const second = store.getState().update({ weight_unit: 'lbs' }).catch(() => 'dropped')
    store.getState().reset()
    await waiting[0].settle()
    await first
    expect(await second).toBe('dropped')
    expect(waiting).toHaveLength(1)
    expect(store.getState().settings.weight_unit).toBe('lbs')
  })

  it('a change made before the first read lands survives it', async () => {
    const { client, waiting } = slowServer({ weight_unit: 'lbs', calorie_target: 1800 })
    const store = createSettingsStore(client, createMemoryStorage())
    const change = store.getState().update({ weight_unit: 'kg' })
    await store.getState().fetch()
    expect(store.getState().settings).toMatchObject({ weight_unit: 'kg', calorie_target: 1800 })
    await waiting[0].settle()
    await change
    expect(store.getState().settings.weight_unit).toBe('kg')
  })
})

describe('settings store — reads that overlap something else', () => {
  // Hands every read and save to the test, to answer in the order it wants.
  function byHand() {
    const reads: { ok: (s: UserSettings) => Promise<void>; fail: () => Promise<void> }[] = []
    const saves: { ok: (s: UserSettings) => Promise<void> }[] = []
    const client = {
      userAPI: {
        getSettings: () => new Promise<UserSettings>((resolve, reject) => {
          reads.push({
            ok: async (s) => { resolve(s); await flush() },
            fail: async () => { reject(new Error('timeout')); await flush() },
          })
        }),
        updateSettings: () => new Promise<UserSettings>((resolve) => {
          saves.push({ ok: async (s) => { resolve(s); await flush() } })
        }),
      },
    } as unknown as LyftrClient
    return { store: createSettingsStore(client, createMemoryStorage()), reads, saves }
  }

  it('a read that succeeds after signing out is not shown to the next person', async () => {
    const { store, reads } = byHand()
    void store.getState().fetch()
    await flush()
    store.getState().reset()
    await reads[0].ok(serverSettings({ display_name: 'Somebody else', calorie_target: 3300 }))
    expect(store.getState().loaded).toBe(false)
    expect(store.getState().settings.calorie_target).toBe(2000)
    // And the next person's own read goes out.
    void store.getState().fetch()
    await flush()
    expect(reads).toHaveLength(2)
    await reads[1].ok(serverSettings({ calorie_target: 1800 }))
    expect(store.getState()).toMatchObject({ loaded: true, loadFailed: false })
    expect(store.getState().settings.calorie_target).toBe(1800)
  })

  it('a read that fails after signing out does not decide onboarding for the next person', async () => {
    const { store, reads } = byHand()
    void store.getState().fetch()
    await flush()
    store.getState().reset()
    void store.getState().fetch()
    await flush()
    await reads[0].fail()
    expect(store.getState()).toMatchObject({ loaded: false, loadFailed: false, onboardingGate: null })
    await reads[1].ok(serverSettings({ onboarded_at: null }))
    expect(store.getState().onboardingGate).toBe(true)
  })

  it('two screens asking at once share one read', async () => {
    const { store, reads } = byHand()
    const both = Promise.all([store.getState().fetch(), store.getState().fetch()])
    await flush()
    expect(reads).toHaveLength(1)
    await reads[0].ok(serverSettings())
    await both
    expect(store.getState()).toMatchObject({ loaded: true, loadFailed: false })
  })

  it('a failed read can be tried again', async () => {
    const { store, reads } = byHand()
    void store.getState().fetch()
    await flush()
    await reads[0].fail()
    expect(store.getState().loadFailed).toBe(true)
    void store.getState().fetch()
    await flush()
    expect(reads).toHaveLength(2)
  })

  it('a read that left before a save and answers after it does not undo the save', async () => {
    const { store, reads, saves } = byHand()
    void store.getState().fetch()
    await flush()
    const save = store.getState().update({ weight_unit: 'kg', onboarding_done: true })
    await saves[0].ok(serverSettings({ weight_unit: 'kg', onboarded_at: '2026-01-01T00:00:00Z' }))
    await save
    await reads[0].ok(serverSettings({ weight_unit: 'lbs', onboarded_at: null, calorie_target: 1800 }))
    expect(store.getState().settings).toMatchObject({ weight_unit: 'kg', calorie_target: 1800, onboarded_at: '2026-01-01T00:00:00Z' })
  })
})

describe('settings store — a read that fails', () => {
  // Measured in a browser before this flag existed: with the GET failing, the settings
  // page rendered the DEFAULTS in its target inputs with no error, and pressing Save
  // sent {calorie_target: 2000, ...} over real targets of 3175. A failed read plus one
  // ordinary click destroyed them. `loaded` alone cannot express that, because it is
  // true in both cases.
  it("flags that the values are substitutes, not the users own", async () => {
    const failing = {
      userAPI: {
        getSettings: async () => { throw new Error('network') },
        updateSettings: async (p: Partial<UserSettings>) => ({ ...serverSettings(), ...p }),
      },
    } as unknown as LyftrClient
    const store = createSettingsStore(failing, createMemoryStorage())

    await store.getState().fetch()

    // Still usable — blocking every screen on a settings read would be worse...
    expect(store.getState().loaded).toBe(true)
    // ...but the app now knows these are not the user's numbers.
    expect(store.getState().loadFailed).toBe(true)
    expect(store.getState().settings.calorie_target).toBe(2000)
  })

  it('is clear when the read succeeds', async () => {
    const { client } = fakeClient(serverSettings({ calorie_target: 3175 }))
    const store = createSettingsStore(client, createMemoryStorage())

    await store.getState().fetch()

    expect(store.getState().loadFailed).toBe(false)
    expect(store.getState().settings.calorie_target).toBe(3175)
  })
})

describe('needsOnboarding', () => {
  const { needsOnboarding } = jest.requireActual('./settings') as typeof import('./settings')
  it('gates only a loaded, successful read with an explicit null onboarded_at', () => {
    expect(needsOnboarding(serverSettings({ onboarded_at: null }), true, false)).toBe(true)
  })
  it('does not gate once onboarded', () => {
    expect(needsOnboarding(serverSettings({ onboarded_at: '2026-01-01T00:00:00Z' }), true, false)).toBe(false)
  })
  it('does not gate an old backend that omits the key', () => {
    expect(needsOnboarding(serverSettings(), true, false)).toBe(false)
  })
  it('does not decide before the read, or after a failed one', () => {
    expect(needsOnboarding(serverSettings({ onboarded_at: null }), false, false)).toBe(false)
    expect(needsOnboarding(serverSettings({ onboarded_at: null }), true, true)).toBe(false)
  })
})

describe('settings store — onboarding writes', () => {
  it('sends onboarding_done but never merges it, and takes onboarded_at from the response', async () => {
    const stored = serverSettings({ onboarded_at: null })
    const calls: unknown[] = []
    const client = {
      userAPI: {
        getSettings: async () => stored,
        updateSettings: async (patch: Record<string, unknown>) => {
          calls.push(patch)
          return { ...stored, goal: patch.goal, onboarded_at: '2026-01-01T00:00:00Z' }
        },
      },
    } as unknown as LyftrClient
    const store = createSettingsStore(client, createMemoryStorage())
    await store.getState().fetch()
    const pending = store.getState().update({ goal: 'build_muscle', onboarding_done: true })
    expect(store.getState().settings).not.toHaveProperty('onboarding_done')
    expect(store.getState().settings.onboarded_at).toBeNull()
    await pending
    expect(calls).toEqual([{ goal: 'build_muscle', onboarding_done: true }])
    expect(store.getState().settings.onboarded_at).toBe('2026-01-01T00:00:00Z')
    expect(store.getState().settings).not.toHaveProperty('onboarding_done')
  })

  it('rolls back only real fields when the write fails', async () => {
    const { client } = fakeClient(serverSettings({ onboarded_at: null, goal: '' }), { fail: true })
    const store = createSettingsStore(client, createMemoryStorage())
    await store.getState().fetch()
    await expect(store.getState().update({ goal: 'lose_weight', onboarding_done: true })).rejects.toThrow()
    expect(store.getState().settings.goal).toBe('')
    expect(store.getState().settings.onboarded_at).toBeNull()
  })
})

describe('settings store — onboarding gate latch', () => {
  const { needsOnboarding } = jest.requireActual('./settings') as typeof import('./settings')
  const gated = (s: ReturnType<ReturnType<typeof createSettingsStore>['getState']>) =>
    needsOnboarding(s.settings, s.loaded, s.loadFailed, s.onboardingGate)

  it('a first read that found the account not onboarded gates, and the account\'s own save ends it', async () => {
    const stored = serverSettings({ onboarded_at: null })
    const client = {
      userAPI: { getSettings: async () => stored, updateSettings: async () => ({ ...stored, onboarded_at: '2026-01-01T00:00:00Z' }) },
    } as unknown as LyftrClient
    const store = createSettingsStore(client, createMemoryStorage())
    expect(gated(store.getState())).toBe(false)
    await store.getState().fetch()
    expect(gated(store.getState())).toBe(true)
    await store.getState().update({ onboarding_done: true })
    expect(gated(store.getState())).toBe(false)
  })

  it('a failed first read goes to the tabs, and a later successful read does not pull the user into onboarding', async () => {
    let fail = true
    const client = {
      userAPI: {
        getSettings: async () => {
          if (fail) throw new Error('network')
          return serverSettings({ onboarded_at: null })
        },
        updateSettings: async (p: Partial<UserSettings>) => ({ ...serverSettings(), ...p }),
      },
    } as unknown as LyftrClient
    const store = createSettingsStore(client, createMemoryStorage())
    await store.getState().fetch()
    expect(store.getState().loadFailed).toBe(true)
    expect(gated(store.getState())).toBe(false)
    fail = false
    await store.getState().fetch()
    expect(store.getState().loadFailed).toBe(false)
    expect(store.getState().settings.onboarded_at).toBeNull()
    expect(gated(store.getState())).toBe(false)
  })

  it('reset() clears the latch so the next signed-in user is judged on their own first read', async () => {
    const { client } = fakeClient(serverSettings({ onboarded_at: null }))
    const store = createSettingsStore(client, createMemoryStorage())
    await store.getState().fetch()
    expect(store.getState().onboardingGate).toBe(true)
    store.getState().reset()
    expect(store.getState().onboardingGate).toBeNull()
    await store.getState().fetch()
    expect(gated(store.getState())).toBe(true)
  })
})

describe('debugReplayOnboarding', () => {
  it('starts false, is set by the setter, and reset() clears it', () => {
    const { client } = fakeClient(serverSettings())
    const store = createSettingsStore(client, createMemoryStorage())
    expect(store.getState().debugReplayOnboarding).toBe(false)
    store.getState().setDebugReplayOnboarding(true)
    expect(store.getState().debugReplayOnboarding).toBe(true)
    store.getState().reset()
    expect(store.getState().debugReplayOnboarding).toBe(false)
  })

  it('is cleared by a successful onboarding_done save, not by other saves or a failed one', async () => {
    const { client } = fakeClient(serverSettings())
    const store = createSettingsStore(client, createMemoryStorage())
    store.getState().setDebugReplayOnboarding(true)
    await store.getState().update({ calorie_target: 1800 })
    expect(store.getState().debugReplayOnboarding).toBe(true)
    await store.getState().update({ onboarding_done: true })
    expect(store.getState().debugReplayOnboarding).toBe(false)

    const failing = fakeClient(serverSettings(), { fail: true })
    const s2 = createSettingsStore(failing.client, createMemoryStorage())
    s2.getState().setDebugReplayOnboarding(true)
    await expect(s2.getState().update({ onboarding_done: true })).rejects.toThrow()
    expect(s2.getState().debugReplayOnboarding).toBe(true)
  })
})


describe('chosenTargets', () => {
  const handed = { calorie_target: 2000, protein_target: 150, carb_target: 250, fat_target: 65 }
  const of = (over: object) => chosenTargets({ ...handed, ...over } as never)

  it('has none where nobody has saved a target', () => {
    expect(of({ targets_chosen: false })).toEqual({})
    expect(of({ targets_chosen: false, calorie_target: 2400 })).toEqual({})
  })

  it('has the numbers where one was saved, and where a server is older and does not say', () => {
    expect(of({ targets_chosen: true })).toEqual(handed)
    expect(of({})).toEqual(handed)
  })

  it('leaves a zero out', () => {
    expect(of({ calorie_target: 0, carb_target: 0, fat_target: 0 })).toEqual({ protein_target: 150 })
    expect(of({ calorie_target: 0, protein_target: 0, carb_target: 0, fat_target: 0 })).toEqual({})
  })
})

describe('settings store: whether targets were chosen', () => {
  const store = () => {
    const client = {
      userAPI: {
        getSettings: async () => serverSettings({ targets_chosen: false }),
        // As the server answers: the flag comes with any target, saved or not.
        updateSettings: async (patch: Partial<UserSettings>) => serverSettings({ targets_chosen: true, ...patch }),
      },
    } as unknown as LyftrClient
    return createSettingsStore(client, createMemoryStorage())
  }

  it('takes it from the answer to a saved target', async () => {
    const s = store()
    await s.getState().fetch()
    expect(s.getState().settings.targets_chosen).toBe(false)
    await s.getState().update({ calorie_target: 2000 })
    expect(s.getState().settings.targets_chosen).toBe(true)
  })

  it('leaves it alone when something else is saved', async () => {
    const s = store()
    await s.getState().fetch()
    await s.getState().update({ weight_unit: 'kg' })
    expect(s.getState().settings.targets_chosen).toBe(false)
  })
})
