// What he does and why, as plain rules.
import type { MoveName } from './moves'

/** How he is while nothing happens. `shy`: eyes shut, a password is being typed; `peek`: half open. */
export type Mood = 'awake' | 'asleep' | 'shy' | 'peek'

/** Where he stands while he waits, which decides what he does there. */
export type Idle = 'home' | 'list' | 'calm' | 'asleep' | 'none'
// By name, for the screens: a bare word in JSX reads as copy to the linter.
export const IDLE: { [K in Idle]: K } = { home: 'home', list: 'list', calm: 'calm', asleep: 'asleep', none: 'none' }
export const MOOD: { [K in Mood]: K } = { awake: 'awake', asleep: 'asleep', shy: 'shy', peek: 'peek' }

const FIDGETS: Record<Exclude<Idle, 'none'>, readonly (readonly [MoveName, number])[]> = {
  home: [['blink', 8], ['blinkTwice', 2], ['glanceDown', 3], ['glanceSide', 2], ['browPerk', 2], ['sigh', 1]],
  list: [['blink', 6], ['pointDown', 3], ['glanceSide', 1], ['browPerk', 1]],
  calm: [['blink', 8], ['blinkTwice', 2], ['browPerk', 1], ['sigh', 1]],
  asleep: [['sigh', 1]],
}

/** The next fidget: by weight, and never the same one twice unless it is a blink. `r` is 0 to 1. */
export function pickFidget(idle: Idle, r: number, last: MoveName | null): MoveName | null {
  if (idle === 'none') return null
  const all = FIDGETS[idle]
  const pool = all.filter(([name]) => name === 'blink' || name !== last || all.length === 1)
  let left = r * pool.reduce((n, [, weight]) => n + weight, 0)
  for (const [name, weight] of pool) {
    left -= weight
    if (left < 0) return name
  }
  return pool[pool.length - 1][0]
}

/** The wait before the next one, ms. Never even, so no loop shows. */
export const fidgetWait = (r: number) => 2200 + r * 3600

/** Taps in a row, each within this long of the last, climb to the laugh. */
export const TAP_AGAIN_MS = 4000
export function tapMove(inARow: number): MoveName {
  return inARow <= 1 ? 'tapHop' : inARow === 2 ? 'tapWave' : inARow === 3 ? 'glanceSide' : 'tapLaugh'
}

/** A gap this long since the last workout is met with a wave, not a word. */
export const LONG_GAP_DAYS = 14
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000)

/** On the first open of a day. `greeted` is the day he last did this, `trained` the last workout's day. */
export function greeting(today: string, greeted: string | null, trained: string | null): 'wake' | 'welcomeBack' | null {
  if (greeted === today) return null
  return trained && days(trained, today) >= LONG_GAP_DAYS ? 'welcomeBack' : 'wake'
}

/** During a rest: asleep, one look up near the end, up when it is over. */
export const PEEK_AT_SECONDS = 10
export function restMood(left: number, done: boolean): 'asleep' | 'peek' | 'up' {
  return done ? 'up' : left <= PEEK_AT_SECONDS ? 'peek' : 'asleep'
}

/** Where he looks while a field is typed in: along the line, down at the form. */
export function typingLook(length: number): number {
  return Math.max(-1, Math.min(1, length / 12 - 1))
}
