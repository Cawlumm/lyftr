// The day the Pro page came by itself, per account: it comes once, and Home asks for nothing of Pro
// on that day. Kept on the phone and there after a sign-out; another phone needs no mark, for the
// workouts come with the account and none there is its first.
import { useEffect } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { todayStr } from '@lyftr/shared'

const keyOf = (account: string) => `lyftr_pro_shown:${account}`

export const useProShownStore = create<{ account: string | null; day: string | null }>(() => ({ account: null, day: null }))

export async function proShownDay(account: string): Promise<string | null> {
  const day = await AsyncStorage.getItem(keyOf(account))
  // A mark made while this was read stands.
  if (useProShownStore.getState().account !== account) useProShownStore.setState({ account, day })
  return useProShownStore.getState().day
}

export function markProShown(account: string): void {
  const day = todayStr()
  useProShownStore.setState({ account, day })
  void AsyncStorage.setItem(keyOf(account), day).catch(() => {})
}

/** Whether it came on `today`, the person's own day, or on a later one for who has flown west since.
 *  Yes until that is known, so nothing shows and goes again. */
export function useProShownToday(account: string | null, today: string): boolean {
  const kept = useProShownStore()
  const known = kept.account === account
  useEffect(() => {
    if (account && !known) proShownDay(account).catch(() => useProShownStore.setState({ account, day: null }))
  }, [account, known])
  return account !== null && (!known || (kept.day ?? '') >= today)
}
