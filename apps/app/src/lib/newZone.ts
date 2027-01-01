import { TextInput } from 'react-native'
import { reloadAppAsync } from 'expo'
import * as Localization from 'expo-localization'
import { anyUnderWay } from '@lyftr/shared'
import { anyCover } from '../components/mascot/covered'
import { storage } from './storage'
import { useSettingsStore, useWorkoutSession } from './lyftr'
import { isForeground } from './outboxTriggers'

// The JavaScript engine takes the phone's time zone when it starts, and another one at no moment that
// can be relied on. So after a flight the JavaScript is loaded again, once, on coming to the front and
// only where nothing can be lost (docs/guides/time.md). The zone read as it starts is the new start:
// that is why it cannot go round in a loop.

const phoneZone = (): string | null => {
  try {
    return Localization.getCalendars()[0]?.timeZone ?? null
  } catch {
    return null
  }
}

/** Pages that only show, by their place in app/. On any other one, open or left open in a tab behind,
 *  something may be typed, bought or under way, so it is left alone. */
export const ONLY_SHOW = new Set([
  '(tabs)', '(tabs)/index', 'year-review',
  '(tabs)/nutrition', '(tabs)/nutrition/index', '(tabs)/nutrition/trends',
  '(tabs)/programs', '(tabs)/programs/index', '(tabs)/programs/[id]',
  '(tabs)/programs/exercise/[exerciseId]/index', '(tabs)/programs/exercise/[exerciseId]/workouts',
  '(tabs)/progress', '(tabs)/progress/index',
  '(tabs)/settings', '(tabs)/settings/index', '(tabs)/settings/credits',
  '(tabs)/weight', '(tabs)/weight/index',
  '(tabs)/workouts', '(tabs)/workouts/index', '(tabs)/workouts/exercises', '(tabs)/workouts/[id]',
  '(tabs)/workouts/exercise/[exerciseId]/index', '(tabs)/workouts/exercise/[exerciseId]/workouts',
  // Asked only once no workout is running: its emptied page lies there a moment longer.
  '(tabs)/workouts/active',
])
const FINISH = 'workout-done'

export interface NavState { routes: { name: string; state?: unknown }[] }
const placesIn = (state: NavState, above = ''): string[] => state.routes.flatMap(({ name, state: inner }) => {
  // The router's own frame around everything.
  const place = name === '__root' ? above : above ? `${above}/${name}` : name
  return [...(place ? [place] : []), ...(inner ? placesIn(inner as NavState, place) : [])]
})

const LOOK_MS = 250
/** Coming to the front starts reads and uploads; this long without any and they are over. */
const CALM_MS = 1000
/** With a slow server it is left for the next time, not done under someone's fingers. */
const GIVE_UP_MS = 15_000

let started = phoneZone()
// Once another zone was seen the clock is not trusted again, not even back in the first one.
let owed = false
let told = started
let afterWorkout = false
let trying = false
let done = false

function inTheWay(state: NavState | undefined): 'workout' | 'page' | null {
  const { session, isHydrated } = useWorkoutSession.getState()
  const places = state ? placesIn(state) : []
  if (session || places.includes(FINISH)) return 'workout'
  if (!isHydrated || !places.length || anyCover() || TextInput.State.currentlyFocusedInput()) return 'page'
  return places.every((place) => ONLY_SHOW.has(place)) ? null : 'page'
}

async function tryReload(state: () => NavState | undefined) {
  if (trying || done) return
  trying = true
  try {
    let calm = 0
    for (let waited = 0; waited < GIVE_UP_MS; waited += LOOK_MS) {
      const why = inTheWay(state())
      if (why) {
        if (why === 'workout') afterWorkout = true
        // The server is told where "now" is with every read of the settings; a reload reads them anyway.
        const here = phoneZone()
        if (here !== told && useSettingsStore.getState().loaded) {
          told = here
          void useSettingsStore.getState().reread()
        }
        return
      }
      if (!isForeground()) return
      if (calm >= CALM_MS) {
        // Behind whatever was written without anyone waiting for it.
        await storage.get('theme').catch(() => null)
        if (!inTheWay(state()) && !anyUnderWay() && isForeground()) {
          done = true
          await reloadAppAsync('new time zone')
          return
        }
        calm = 0
      }
      await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
      calm = anyUnderWay() ? 0 : calm + LOOK_MS
    }
  } finally {
    trying = false
  }
}

/** On coming to the front. `state`: what the navigator holds. */
export function lookAtZone(state: () => NavState | undefined): void {
  const here = phoneZone()
  started ??= here
  if (here && here !== started) owed = true
  if (owed) void tryReload(state)
}

/** Another page is shown: when a workout was in the way, it may be over and its finish page left. */
export function pageLeft(state: () => NavState | undefined): void {
  if (!afterWorkout || inTheWay(state()) === 'workout') return
  afterWorkout = false
  void tryReload(state)
}
