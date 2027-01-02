// What an exercise takes to do at a place, and what may be offered in another's stead. No coach has
// read these, so every doubt goes to "no": what is not surely there is missing.

import type { Exercise } from '../types'
import { isBodyOnly, liftPictureOf } from '../utils/liftPicture'
import type { RolePick } from '../utils/roles'

/** Beside the equipment slugs, what a place may say it has. Nothing of these is taken for granted. */
export const BENCH = 'bench'
export const PULL_UP_BAR = 'pull-up-bar'
export const DIP_BARS = 'dip-bars'
export const RACK = 'rack'

export const bare = (equipment: string | undefined) => !equipment || isBodyOnly(equipment)

export const englishName = (e: Exercise): string => (e.catalog_name ?? e.name).toLowerCase()

const HANGS = /pull[ -]?ups?\b|pullups?\b|chin[ -]?ups?\b|\bchin\b|inverted row|hanging|muscle up/
// "Chin" as a place to lower a weight to or a stretch, and a bar hung by chains: nothing to hang from.
const NOT_HANGING = /\b(to chin|chin to)\b|hanging bar/
const DIPS = /\bdips?\b/
// A dip of the knees under a barbell, not the movement on two bars.
const NOT_DIPS = /jerk dip/
const ON_BENCH = /bench|incline|decline|preacher|seated|skull ?crusher|pull[ -]?over|hip thrust|step[ -]?ups?\b|box squat|^dumbbell flyes|\bjm press/
const NO_BENCH = /floor|no .*bench|^kettlebell seated press$/
/** Lying down with these in the hands is lying on a bench unless the name says the floor. */
const LYING_ON = ['barbell', 'dumbbell', 'e-z-curl-bar', 'cable']
/** Cable rows that have their own seat. */
const OWN_SEAT = /seated .*rows?\b/

// A loaded bar that starts on the back or over the chest has to come from somewhere and be put back.
const FROM_RACK = /squat|bench press|good morning|lunge|step ups?|calf raise|(jm|board|neck|pin) press|presses|behind[ -](the )?neck|seated .*press/
const NO_RACK = /hack|jefferson|zercher|jump|floor|clean|snatch/
const needsRack = (e: Exercise, name: string) => e.equipment === 'barbell' && FROM_RACK.test(name) && !NO_RACK.test(name)

function needsBench(e: Exercise, name: string): boolean {
  if (NO_BENCH.test(name)) return false
  const named = name.includes('bench')
  // A machine is its own seat and bench; a Smith machine is only the bar.
  if (e.equipment === 'machine' && !name.includes('smith')) return false
  if (e.equipment === 'cable' && !named && OWN_SEAT.test(name)) return false
  // A stretch done sitting is done on the floor.
  if (e.category === 'stretching' && !named) return false
  return ON_BENCH.test(name) || (name.includes('lying') && LYING_ON.includes(e.equipment))
}

/** True when everything the exercise takes is at the place. */
export function canDo(e: Exercise, pick: RolePick | undefined, place: readonly string[]): boolean {
  const has = (thing: string) => place.includes(thing)
  if (!bare(e.equipment) && !has(e.equipment)) return false
  const name = englishName(e)
  const picture = liftPictureOf(e)
  // A dip machine is itself the thing to dip on.
  if (DIPS.test(name) && !NOT_DIPS.test(name) && e.equipment !== 'machine') return has(ON_BENCH.test(name) ? BENCH : DIP_BARS)
  if (picture === 'doll-pull-up' || picture === 'doll-hang' || (HANGS.test(name) && !NOT_HANGING.test(name) && e.equipment !== 'machine')) {
    return has(PULL_UP_BAR)
  }
  if (needsRack(e, name) && !has(RACK) && !has('machine')) return false
  if ((pick?.needs === 'bench' || needsBench(e, name)) && !has(BENCH)) return false
  // The starter plan's 'gym': what only a gym's racks and stacks offer.
  return !(pick?.needs === 'gym' && !has('machine') && !has('cable'))
}

/** Never put in another's place, for anyone: they cannot be done safely unasked. */
const NEVER = /handstand|jump|bound|\bleap|\bhops?\b|muscle up/
/** Only for somebody experienced. */
const HARD = /pull[ -]?ups?\b|pullups?\b|chin[ -]?ups?\b|\bchin\b|\bdips?\b/

export function mayOffer(e: Exercise, pick: RolePick, experience: string | undefined): boolean {
  const name = englishName(e)
  if (NEVER.test(name) || e.category === 'plyometrics' || e.category === 'stretching') return false
  return experience === 'experienced' || !(pick.seasoned || pick.heavy || HARD.test(name))
}
