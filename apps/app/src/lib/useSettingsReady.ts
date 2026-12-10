import { useCallback, useEffect, useState } from 'react'
import { useSettingsStore } from './lyftr'

// A form that seeds from API data converts weights with the user's unit, so it must not seed from
// the store's defaults. `fetch` marks a failed read as loaded-on-defaults, hence `!loadFailed`.
export function useSettingsReady() {
  const fetch = useSettingsStore((s) => s.fetch)
  const loaded = useSettingsStore((s) => s.loaded)
  const loadFailed = useSettingsStore((s) => s.loadFailed)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => { void fetch() }, [fetch])

  const retry = useCallback(() => {
    setRetrying(true)
    void fetch().finally(() => setRetrying(false))
  }, [fetch])

  return { ready: loaded && !loadFailed, failed: loaded && loadFailed && !retrying, retrying, retry }
}
