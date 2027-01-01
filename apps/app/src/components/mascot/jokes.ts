// When he may tell one: once a visit, the jokes in turn. Where they may be told is for the screen to
// say: Home when he is tapped, and the end of a workout with no set missed. A visit ends when the app
// is put away.
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { MascotPose } from '../ui/brand'
import { MASCOT_ART } from './art.generated'
import { nameOf } from './pictures'
import { trackFor } from './track'

export const JOKE_KEY = 'mascot.joke'

let spent = false
/** How many have been told, to know whose turn it is. */
let told = 0
void AsyncStorage.getItem(JOKE_KEY).then((n) => { told = Number(n) || 0 }).catch(() => {})
AppState.addEventListener('change', (state) => { if (state === 'background') spent = false })

/** No joke for the rest of this visit. */
export function spendJoke(): void {
  spent = true
}

/** The joke to tell now, and it is told; null when this visit has had its one, or nothing leads there from the pose. */
export function takeJoke(pose: MascotPose): string | null {
  if (spent) return null
  const name = MASCOT_ART.jokes[told % MASCOT_ART.jokes.length]
  if (!name || !trackFor([name], nameOf(pose), MASCOT_ART.frames)) return null
  spent = true
  told += 1
  void AsyncStorage.setItem(JOKE_KEY, String(told)).catch(() => {})
  return name
}

/** For tests: as the app is when it is first opened. */
export function forgetJokes(): void {
  spent = false
  told = 0
}
