import { useState } from 'react'
import { makeMutable, type SharedValue } from 'react-native-reanimated'
import { LYFTR_BAR } from '../../../theme/lyftrMotion'

/** 0 not on, 1 a real part, 2 a stand-in for a question that was skipped. */
export type PartKind = 0 | 1 | 2

export interface PartValues {
  kind: SharedValue<PartKind>
  /** Its way to the bar, 0 to 1; the left plate is on from `flight.leftLands`, the right from 1. */
  p: SharedValue<number>
  opacity: SharedValue<number>
}

export interface BarValues {
  x: SharedValue<number>
  y: SharedValue<number>
  scale: SharedValue<number>
  opacity: SharedValue<number>
  tilt: SharedValue<number>
  rock: SharedValue<number>
  dip: SharedValue<number>
  hop: SharedValue<number>
  squash: SharedValue<number>
  bend: SharedValue<number>
  /** Where `bend` is settling. */
  bendRest: SharedValue<number>
  /** Plates floating off the bar, 0 to 1. */
  apart: SharedValue<number>
  outlines: SharedValue<number>
  /** Skipped parts: 1 grey, 0 brand colour. */
  slate: SharedValue<number>
  /** All parts falling off, 0 to 1. At 1 there is nothing left to draw. */
  shed: SharedValue<number>
  tile: SharedValue<number>
  tileScale: SharedValue<number>
  /** 1 while the bar is drawn pale (on dark, or on its own tile). */
  pale: SharedValue<number>
  spark: SharedValue<number>
  /** 1 while there is nothing to celebrate: the whole bar is grey. */
  grey: SharedValue<number>
  /** 1 is the barbell the mascot holds: small plates at the very ends of the bar. */
  held: SharedValue<number>
  parts: readonly [PartValues, PartValues, PartValues, PartValues]
}

export interface BarStart {
  x: number
  y: number
  scale: number
  opacity?: number
  outlines?: number
  kinds: readonly PartKind[]
  pale: boolean
  /** How far it sags, when that does not follow from the parts on it. */
  bend?: number
  /** Fully loaded, about to drop its parts: the start of its entrance. */
  loaded?: boolean
}

function create(s: BarStart): BarValues {
  const part = (i: number): PartValues => {
    const on = s.kinds[i] ?? 0
    return { kind: makeMutable<PartKind>(on), p: makeMutable(on === 1 ? 1 : 0), opacity: makeMutable(on ? 1 : 0) }
  }
  const bend: number = s.bend ?? (s.loaded ? 1 : LYFTR_BAR.bend.rest[s.kinds.filter(Boolean).length])
  const v = makeMutable
  return {
    x: v(s.x), y: v(s.y), scale: v(s.scale), opacity: v(s.opacity ?? 1), tilt: v(0), rock: v(0), dip: v(0), hop: v(0), squash: v(0),
    bend: v(bend), bendRest: v(bend), apart: v(0), outlines: v(s.outlines ?? 0), slate: v(1), shed: v(s.loaded ? 0 : 1), tile: v(0), tileScale: v(1),
    pale: v(s.pale ? 1 : 0), spark: v(1), grey: v(0), held: v(0), parts: [part(0), part(1), part(2), part(3)],
  }
}

/** The bar's shared values, made once. Whoever holds them moves the bar; LyftrBar only draws it. */
export function useLyftrBar(start: () => BarStart): BarValues {
  return useState(() => create(start()))[0]
}
