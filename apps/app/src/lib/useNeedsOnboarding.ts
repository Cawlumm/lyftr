import { needsOnboarding } from '@lyftr/shared'
import { useSettingsStore } from './lyftr'

// The route gate's one input. The decision itself lives in `needsOnboarding`; this only
// binds it to the app's settings store.
export function useNeedsOnboarding(): boolean {
  const settings = useSettingsStore((s) => s.settings)
  const loaded = useSettingsStore((s) => s.loaded)
  const loadFailed = useSettingsStore((s) => s.loadFailed)
  const gate = useSettingsStore((s) => s.onboardingGate)
  return needsOnboarding(settings, loaded, loadFailed, gate)
}
