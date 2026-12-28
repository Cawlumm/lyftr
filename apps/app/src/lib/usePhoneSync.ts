import { useEffect } from 'react'
import { AppState } from 'react-native'
import { useAuthStore } from './lyftr'
import { phoneAccount } from './phoneAccount'

// Mounted once from the root layout: the app opened, back in front, or going to the back. An edit asks
// for its own visit, and no signal is tried again (packages/shared/src/phone/account.ts).
export function usePhoneSync() {
  const onPhone = useAuthStore((s) => s.place === 'phone')
  useEffect(() => {
    if (!phoneAccount || !onPhone) return
    const account = phoneAccount
    let gone = false
    const read = () => { void account.hydrate().catch(() => {}).then(() => { if (!gone) account.opened() }) }
    read()
    const sub = AppState.addEventListener('change', (state) => {
      // Not read yet (started while the phone was locked): read now, then visit.
      if (state === 'active') { if (account.use.getState().isHydrated) account.opened(); else read() }
      else if (state === 'background') account.closing()
    })
    return () => { gone = true; sub.remove() }
  }, [onPhone])
}
