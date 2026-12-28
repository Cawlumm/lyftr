import { useCallback, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import type { SignInMethods } from '@lyftr/shared'
import { askHostedInfo } from '../../lib/hostedAccount'
import { phoneAccount } from '../../lib/phoneAccount'
import { providersOf } from './SocialButtons'

// A server without this question has only passwords.
const ask = () => phoneAccount!.signInMethods().catch((error): SignInMethods => {
  if (error?.response?.status === 404) return { password: true, social: [] }
  throw error
})

/** How the account can be signed in to, and with what a person shows here that it is theirs. */
export function useProof() {
  const signedIn = phoneAccount!.use((s) => s.session === 'in')
  const [methods, setMethods] = useState<SignInMethods | null>(null)

  // Again on every return: a password may have been set, and that can take a provider away.
  useFocusEffect(useCallback(() => { if (signedIn) ask().then(setMethods, () => {}) }, [signedIn]))

  /** Asked at the moment it is needed, and rejects without an answer: a guess would leave somebody with
   *  no way to show who they are. `by` is the provider to ask. Apple before a password: only a fresh
   *  sign-in lets the server tell Apple that the account is gone. */
  const prove = useCallback(async () => {
    const [now, info] = await Promise.all([ask(), askHostedInfo()])
    setMethods(now)
    const can = providersOf(info)
    const linked = now.social.map((s) => s.provider).filter((p) => can.includes(p))
    const by = linked.includes('apple') ? 'apple' : now.password ? null : linked[0] ?? null
    return { password: now.password, by }
  }, [])
  return { methods, prove }
}
