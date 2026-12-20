import { useId, type ReactNode } from 'react'
import { Platform } from 'react-native'
import Svg, { Defs, LinearGradient, Stop } from 'react-native-svg'

// The shared kit of the clay objects. The art is a fixed illustration palette (mid-tone gradients
// that read on both the light and the dark surface), kept here once; nothing else draws from it.

export type ObjectProps = { size?: number }

const FAMILIES = {
  steel: ['#EAF0F8', '#B4C3D9', '#7388A8'],
  navy: ['#4B6BA3', '#233A66', '#0E1A36'],
  sky: ['#C2E5FF', '#6EBBFF', '#3A86D6'],
  peach: ['#FFCBAA', '#FF9F6E', '#DE6A3A'],
  rose: ['#FFCDDD', '#FF8FB4', '#D4528A'],
  cyan: ['#B0F2FF', '#3FD1EF', '#0098BA'],
  gold: ['#FFEBA6', '#FBBF24', '#D18A06'],
  lilac: ['#DED3FF', '#A98BFF', '#7253D8'],
} as const

export type Family = keyof typeof FAMILIES
export const SHADOW = '#0A1433'
export const INK = '#04101C'

const HIDDEN =
  Platform.OS === 'web'
    ? { 'aria-hidden': true }
    : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }

// Gradient ids are unique per mounted object: two rows drawing the same object share no id, so one
// unmounting (or a hidden duplicate) never takes the other's fill with it. useId's colons are not
// valid in a url(#...) reference on every renderer.
export function useArt(families: readonly Family[]) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const fill = (f: Family) => `url(#${uid}${f})`
  const defs = (
    <Defs>
      {families.map((f) => (
        <LinearGradient key={f} id={`${uid}${f}`} x1="0.1" y1="0" x2="0.9" y2="1">
          <Stop offset="0" stopColor={FAMILIES[f][0]} />
          <Stop offset="0.55" stopColor={FAMILIES[f][1]} />
          <Stop offset="1" stopColor={FAMILIES[f][2]} />
        </LinearGradient>
      ))}
    </Defs>
  )
  return { fill, defs, stops: FAMILIES }
}

// Decorative: the row it sits in carries the name, so the art is hidden from assistive tech.
export function ObjectFrame({ size = 96, children }: { size?: number; children: ReactNode }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 96 96" {...HIDDEN}>
      {children}
    </Svg>
  )
}
