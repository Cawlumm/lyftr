import type { ExtendedBodyPart, Slug } from 'react-native-body-highlighter'

// How the body figures are drawn, in one place: the exercise page's diagram and the muscle picker
// must agree on which colour means "main" and which "also works". `main` is the charts' colour,
// `also` the same one thinned into the page, `rest` a muscle not named.
const BODY = {
  light: { main: '#0f7286', also: '#8ebcc9', rest: '#ced4dd' },
  dark: { main: '#38d8fb', also: '#226e8d', rest: '#2d3544' },
} as const

export const bodyFigure = (isDark: boolean) => {
  const c = BODY[isDark ? 'dark' : 'light']
  // [intensity 1 = secondary, intensity 2 = main], the order react-native-body-highlighter reads.
  return { ...c, colors: [c.also, c.main] as const }
}

// The figure's own art carries a grey on every part, which wins over `defaultFill`: a part that is
// not named has to be handed the resting colour itself.
const PARTS: readonly Slug[] = [
  'abs', 'adductors', 'ankles', 'biceps', 'calves', 'chest', 'deltoids', 'feet', 'forearm', 'gluteal', 'hair', 'hamstring', 'hands',
  'head', 'knees', 'lower-back', 'neck', 'obliques', 'quadriceps', 'tibialis', 'trapezius', 'triceps', 'upper-back',
]
export const withRest = (data: readonly ExtendedBodyPart[], rest: string): ExtendedBodyPart[] => [
  ...data,
  ...PARTS.filter((slug) => !data.some((d) => d.slug === slug)).map((slug) => ({ slug, styles: { fill: rest } })),
]
