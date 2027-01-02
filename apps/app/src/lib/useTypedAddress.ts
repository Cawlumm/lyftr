import { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import type { ServerInfo, UiMessage } from '@lyftr/shared'
import { useServerStore } from './lyftr'
import type { SettleAddress } from './useServerUrlForm'

/** What a form with a password learns before it is sent. `ask`: the server is another one than the
 *  password was typed for, so it is gone and has to be typed again. `info`: a server connected just now. */
export type TypedAddress = { failure: UiMessage } | { ask: boolean; info: ServerInfo | null }

/** An address typed and not saved is the server meant: Sign in and Create account save and test it
 *  first. `dropPassword` runs whenever the server changes, however that was done, except when the form
 *  itself saves the first one: then the password was typed for what is in the box. */
export function useTypedAddress(dropPassword: () => void) {
  const serverUrl = useServerStore((s) => s.serverUrl)
  const form = useRef<SettleAddress>(null)
  const keep = useRef(false)
  // The first address, saved from here, that did not answer: no server has had the password yet.
  const unanswered = useRef<string | null>(null)
  const [settling, setSettling] = useState(false)
  useEffect(() => {
    if (!keep.current) dropPassword()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the server changes
  }, [serverUrl])

  const settle = async (): Promise<TypedAddress> => {
    // In a browser no address is the page's own server.
    const first = (!serverUrl && Platform.OS !== 'web') || serverUrl === unanswered.current
    keep.current = first
    setSettling(true)
    try {
      const found = await form.current?.() ?? 'same'
      if (found === 'same') return { ask: false, info: null }
      if ('key' in found) {
        if (first) unanswered.current = useServerStore.getState().serverUrl
        return { failure: found }
      }
      unanswered.current = null
      return { ask: !first, info: found }
    } finally {
      keep.current = false
      setSettling(false)
    }
  }

  return { form, settle, settling }
}
