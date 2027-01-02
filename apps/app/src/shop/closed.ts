// The hosted service can close its shop. It says so on /info, which is asked when the app is opened or
// comes back, and when the Pro page opens. No answer, or an older server's, leaves the last word.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { testServerConnection } from '@lyftr/shared'
import { hostedUrl } from '../lib/lyftr'

const KEY = 'lyftr_shop_closed'

/** `openAt`: when the service last said here that it is open. Null while only the kept word is known. */
export const useClosed = create<{ closed: boolean; openAt: number | null }>(() => ({ closed: false, openAt: null }))

let said = false
const loaded = AsyncStorage.getItem(KEY)
  .then((raw) => { if (raw === '1' && !said) useClosed.setState({ closed: true }) })
  .catch(() => {})

let asking: Promise<void> | null = null
let askedAt = 0

/** Never rejects. */
export function askClosed(): Promise<void> {
  if (!hostedUrl) return loaded
  askedAt = Date.now()
  return (asking ??= (async () => {
    await loaded
    const answer = await testServerConnection(hostedUrl)
    const closed = answer.ok ? answer.info?.shop_closed : undefined
    if (typeof closed !== 'boolean') return
    said = true
    useClosed.setState({ closed, openAt: closed ? null : Date.now() })
    await AsyncStorage.setItem(KEY, closed ? '1' : '0')
  })().catch(() => {}).finally(() => { asking = null }))
}

const AGAIN_MS = 10 * 60_000

/** For a moment that comes often. */
export const askClosedAgain = (): void => { if (Date.now() - askedAt > AGAIN_MS || Date.now() < askedAt) void askClosed() }
