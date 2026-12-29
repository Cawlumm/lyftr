import { needsOnboarding } from '@lyftr/shared'
import { useSettingsStore } from './lyftr'

// The route gate's one input. The decision itself lives in `needsOnboarding`; this only
// binds it to the app's settings store.
export function useNeedsOnboarding(): boolean {
  const settings = useSettingsStore((s) => s.settings)
  const loaded = useSettingsStore((s) => s.loaded)
  const loadFailed = useSettingsStore((s) => s.loadFailed)
  const gate = useSettingsStore((s) => s.onboardingGate)
  const replay = useSettingsStore((s) => s.debugReplayOnboarding)
  // Build-time dev tool (not a runtime server decision, so __DEV__, not demo_mode): the replay
  // flag forces the flow for an onboarded account, once settings are read.
  if (__DEV__ && replay && loaded && !loadFailed) return true
  return needsOnboarding(settings, loaded, loadFailed, gate)
}
