import { useEffect, useState } from 'react'
import { Platform } from 'react-native'
import {
  testServerConnection,
  normalizeServerUrl,
  isInsecureServerUrl,
  ownServerUrl,
  type ServerInfo,
  type UiMessage,
} from '@lyftr/shared'
import { useAuthStore, useServerStore } from './lyftr'

// What the form last learned, kept as its inputs so the line follows a language switch.
export type ServerResult =
  | { kind: 'invalid' }
  | { kind: 'required' }
  | { kind: 'connected'; name: string; version: string }
  | { kind: 'saved'; failure: UiMessage }

/** Saves and tests an address that was typed and not saved, for a form that is sent with it still in the
 *  box. 'same' is nothing to do; otherwise it answered, or this is what was wrong. */
export type SettleAddress = () => Promise<'same' | ServerInfo | UiMessage>

// Type a server address, save it, probe it. The sign-in row and Settings both render this.
export function useServerUrlForm() {
  const savedUrl = useServerStore(ownServerUrl)
  const cloudOffered = useServerStore((s) => s.cloudOffered)
  const setServerUrl = useServerStore((s) => s.setServerUrl)
  const seed = () => savedUrl || (cloudOffered ? useServerStore.getState().lastOwnUrl : '')
  const [url, setUrlText] = useState(seed)
  const [result, setResult] = useState<ServerResult | null>(null)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    setUrlText(seed())
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-seed only when the saved server changes
  }, [savedUrl])

  const setUrl = (text: string) => {
    setResult(null)
    setUrlText(text)
  }

  const save = async (): Promise<ServerInfo | UiMessage> => {
    setTesting(true)
    setResult(null)
    const base = normalizeServerUrl(url)
    if (url.trim() && !base) {
      setResult({ kind: 'invalid' })
      setTesting(false)
      return { key: 'auth.validation.serverAddress' }
    }
    // Blank, or the cloud's own address typed by someone signed in to their server, would move
    // a live session to another operator without the sign-out that the tiles put in front of it.
    const { defaultServerUrl } = useServerStore.getState()
    const crossesToCloud = base === defaultServerUrl && useAuthStore.getState().isAuthenticated
    if (cloudOffered && (!url.trim() || crossesToCloud)) {
      setResult({ kind: 'required' })
      setTesting(false)
      return { key: 'server.choice.urlRequired' }
    }
    // Warn-but-save: the choice is authoritative right away; the probe is advisory. Gating the
    // save on a successful probe leaves a user whose server is unreachable unable to store a
    // URL at all, the dead end hit when the device itself blocks the connection (#79).
    await setServerUrl(base)
    const probe = await testServerConnection(base)
    setResult(
      probe.ok
        ? { kind: 'connected', name: probe.info.name, version: probe.info.version }
        : { kind: 'saved', failure: probe.failure },
    )
    setTesting(false)
    // The details are under the address; the form's own line says only what stopped it.
    return probe.ok ? probe.info : { key: 'auth.validation.serverFailed' }
  }

  const settle: SettleAddress = async () => {
    const typed = url.trim()
    // An app with no server has nowhere to send a form; a browser has its own origin.
    if (!typed && !savedUrl && !cloudOffered && Platform.OS !== 'web') {
      setResult({ kind: 'invalid' })
      return { key: 'auth.validation.serverAddress' }
    }
    if (typed === savedUrl || (savedUrl && normalizeServerUrl(typed) === savedUrl)) return 'same'
    return save()
  }

  return { url, setUrl, result, testing, save, settle, insecure: isInsecureServerUrl(savedUrl), savedUrl }
}
