// The pictures the climb is drawn from, warmed ahead of it, so that a walk starts on a whole page.
import { useCallback, useEffect, useState } from 'react'
import type { ImageSourcePropType } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { picturesOf } from '../mascot'
import type { MascotPose } from '../ui/brand'
import { preloadPictures } from '../onboarding/preloadArt'
import { useWorn } from './gear'
import { hopSet } from './hopFrames'
import type { Gear } from './rewards'

const PLATES: ImageSourcePropType[] = [
  require('../../../assets/lift/wide-bright.webp'),
  require('../../../assets/lift/wide-blue.webp'),
  require('../../../assets/lift/wide-violet.webp'),
]
export const GREY_PLATE: ImageSourcePropType = require('../../../assets/goals/plate-grey.webp')
export const plateColor = (step: number): ImageSourcePropType => PLATES[(step - 1) % PLATES.length]

/** 'late': not there in time; the climb shows where things stand and keeps the walk for next time. */
export type Pictures = 'loading' | 'ready' | 'late'

const WAIT_MS = 1000
const POSES: MascotPose[] = ['mascotLookup', 'mascotParty']
const gearOf = (names: string) => (names ? (names.split(',') as Gear[]) : [])

export function preloadClimb(worn: readonly Gear[]): Promise<void> {
  const him = POSES.flatMap((pose) => picturesOf(pose, worn))
  return preloadPictures(`climb:${worn.join(',')}`, [GREY_PLATE, ...PLATES, ...him, ...(hopSet(worn)?.frames.map((f) => f.source) ?? [])])
}

/** The climb on the Pro page has him with nothing on. */
export const warmPreview = () => preloadClimb([])

/** On the pages that lead to the climb. */
export function useWarmClimb(on = true): void {
  const names = useWorn().join(',')
  useEffect(() => {
    if (on) void preloadClimb(gearOf(names))
  }, [on, names])
}

export function useClimbPictures(worn: readonly Gear[]): Pictures {
  const [pictures, setPictures] = useState<Pictures>('loading')
  const names = worn.join(',')
  // Each time the climb is looked at again, so one that was late is asked once more.
  useFocusEffect(useCallback(() => {
    let waiting = true
    setPictures((was) => (was === 'late' ? 'loading' : was))
    const timer = setTimeout(() => { waiting = false; setPictures((was) => (was === 'ready' ? was : 'late')) }, WAIT_MS)
    void preloadClimb(gearOf(names)).then(() => {
      if (!waiting) return
      clearTimeout(timer)
      setPictures('ready')
    })
    return () => { waiting = false; clearTimeout(timer) }
  }, [names]))
  return pictures
}
