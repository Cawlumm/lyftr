import { useEffect, useRef } from 'react'
import { useNavigationContainerRef, usePathname } from 'expo-router'
import { create } from 'zustand'
import { todayStr } from '@lyftr/shared'
import { lookAtZone, pageLeft, type NavState } from './newZone'
import { onForeground } from './outboxTriggers'

/** Counts the times today became another day. */
const useCount = create(() => ({ count: 0 }))

const msToMidnight = () => {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime()
}

// An app left open over midnight, or opened again the next day, kept the day it was left on. Looked at
// when it comes to the front and once at midnight.
export function startDayWatch(): () => void {
  let day = todayStr()
  let timer: ReturnType<typeof setTimeout> | undefined
  const look = () => {
    const today = todayStr()
    if (today !== day) {
      day = today
      useCount.setState((s) => ({ count: s.count + 1 }))
    }
    clearTimeout(timer)
    timer = setTimeout(look, msToMidnight() + 1000)
  }
  look()
  const stop = onForeground(look)
  return () => { clearTimeout(timer); stop() }
}

/** Mounted once from the root layout: the day, and the zone it is a day in. */
export function useDayWatch() {
  const navigation = useNavigationContainerRef()
  const state = useRef(() => (navigation.isReady() ? navigation.getRootState() as NavState : undefined)).current
  useEffect(startDayWatch, [])
  useEffect(() => onForeground(() => lookAtZone(state)), [state])
  const path = usePathname()
  useEffect(() => pageLeft(state), [path, state])
}

/** For a page that stays mounted and says "today": it reads again on a new day. */
export function useOnNewDay(read: () => unknown) {
  const count = useCount((s) => s.count)
  const seen = useRef(count)
  useEffect(() => {
    if (seen.current === count) return
    seen.current = count
    read()
  }, [count, read])
}
