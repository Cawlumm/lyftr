// What is asked of the hosted service before anybody is signed in to it. Everything with a session is
// phoneAccount's (docs/guides/sync.md).
import { useEffect, useRef, useState } from 'react'
import { createClient, i18n, refreshServerInfoFor, testServerConnection, useServerInfoFor } from '@lyftr/shared'
import { hostedUrl } from './lyftr'

const nothing = { get: async () => null, set: async () => {}, remove: async () => {} }
const { authAPI } = createClient(nothing, { defaultServerUrl: hostedUrl })

export const forgotPassword = (email: string) => authAPI.forgotPassword(email, i18n.language)
export const resetPassword = authAPI.resetPassword

/** The service's /info; null until it has answered. */
export const useHostedInfo = () => useServerInfoFor(hostedUrl, testServerConnection)

/** The same, asked now. Rejects without an answer. */
export async function askHostedInfo() {
  const answer = await testServerConnection(hostedUrl)
  if (!answer.ok) throw new Error('no answer from the service')
  await refreshServerInfoFor(hostedUrl, async () => answer)
  return answer.info
}

const ASK_AGAIN_MS = 4_000

/** Whether the service cannot be reached. It is asked again until it can, and at once by `again`. */
export function useNoConnection(): { none: boolean; asking: boolean; again: () => void } {
  const [none, setNone] = useState(false)
  const [asking, setAsking] = useState(false)
  const now = useRef<() => void>(() => {})
  useEffect(() => {
    let gone = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = async () => {
      const answer = await testServerConnection(hostedUrl)
      if (gone) return
      setNone(!answer.ok)
      if (answer.ok) void refreshServerInfoFor(hostedUrl, async () => answer)
      else { clearTimeout(timer); timer = setTimeout(ask, ASK_AGAIN_MS) }
    }
    now.current = () => { setAsking(true); void ask().finally(() => { if (!gone) setAsking(false) }) }
    void ask()
    return () => { gone = true; clearTimeout(timer) }
  }, [])
  return { none, asking, again: () => now.current() }
}
