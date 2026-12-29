import { create } from 'zustand'
import { StorageAdapter } from '../storage'

// Mirrors web/src/hooks/useTheme.ts: theme is 'light' | 'dark', persisted under the
// 'theme' key, with a toggle. The default is a parameter so web (dark-first) and mobile
// (light-first, per product) can share this logic while choosing their own default.
export type ThemeMode = 'light' | 'dark'
const THEME_KEY = 'theme'
export type ThemeChoice = ThemeMode | 'system'

export interface ThemeStore {
  /** What is drawn. */
  mode: ThemeMode
  /** What was picked: 'system' draws what the device is set to. */
  choice: ThemeChoice
  /** What the device is set to, told by the app. */
  device: ThemeMode
  setDevice: (m: ThemeMode) => void
  isHydrated: boolean
  hydrate: () => Promise<void>
  setMode: (m: ThemeChoice) => Promise<void>
  toggle: () => Promise<void>
}

export function createThemeStore(storage: StorageAdapter, defaultMode: ThemeMode = 'light') {
  const persist = async (m: ThemeChoice) => {
    await storage.set(THEME_KEY, m)
  }
  const drawn = (choice: ThemeChoice, device: ThemeMode): ThemeMode => (choice === 'system' ? device : choice)
  return create<ThemeStore>((set, get) => ({
    mode: defaultMode,
    choice: defaultMode,
    device: defaultMode,
    isHydrated: false,
    hydrate: async () => {
      // The app waits for this: unread is the default.
      const stored = await storage.get(THEME_KEY).catch(() => null)
      const choice: ThemeChoice = stored === 'light' || stored === 'dark' || stored === 'system' ? stored : defaultMode
      set({ choice, mode: drawn(choice, get().device), isHydrated: true })
    },
    setDevice: (device) => set({ device, mode: drawn(get().choice, device) }),
    setMode: async (choice) => {
      await persist(choice)
      set({ choice, mode: drawn(choice, get().device) })
    },
    toggle: async () => {
      await get().setMode(get().mode === 'dark' ? 'light' : 'dark')
    },
  }))
}
