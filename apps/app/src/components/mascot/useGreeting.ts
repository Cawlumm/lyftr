import { useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { greeting } from './mood'
import type { Play } from './Mascot'

export const GREETED_KEY = 'mascot.greeted'

/**
 * The hello of the first open of a day, once. `trained` is the last workout's day, and undefined while
 * that is not yet known: he does not greet before he can tell a long gap from a short one.
 */
export function useGreeting(today: string, trained: string | null | undefined): Play | null {
  const [play, setPlay] = useState<Play | null>(null)
  const known = trained !== undefined
  useEffect(() => {
    if (!known) return
    let gone = false
    void (async () => {
      const greeted = await AsyncStorage.getItem(GREETED_KEY)
      const move = greeting(today, greeted, trained ?? null)
      if (gone || !move) return
      await AsyncStorage.setItem(GREETED_KEY, today)
      setPlay({ move, key: today })
    })().catch(() => {})
    return () => { gone = true }
  }, [today, known, trained])
  return play
}
