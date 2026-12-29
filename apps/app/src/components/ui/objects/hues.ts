// The colours of the onboarding art and of what it stands on, in one place, so no screen carries a
// colour of its own. One blue for every option and one teal for the pick.

/** The next workout's card on Home. */
export const CARD_TINT = { light: '#E0EFFD', dark: '#1B3558' } as const

// An option: its fill from the picture's side to the words' (`rest` ends on the raised surface), its
// edge, the light its picture stands in and the shadow under it.
export const CHOICE = {
  light: { rest: '#D9ECFB', picked: ['#7FDDEE', '#D3F3FA'], edge: 'rgba(20,60,110,0.10)', light: '#FFFFFF', lightOpacity: 0.95, shadow: '#143C6E', shadowOpacity: 0.2 },
  dark: { rest: '#1F4378', picked: ['#1791AC', '#17508A'], edge: 'rgba(148,190,235,0.14)', light: '#A0D2FF', lightOpacity: 0.34, shadow: '#000000', shadowOpacity: 0.45 },
} as const

// The tile an exercise's picture sits on in the plan: a light in the middle of a blue.
export const PLAN_TILE = { light: { middle: '#FFFFFF', edge: '#CBE5FC' }, dark: { middle: '#4D7FB8', edge: '#1F4C86' } } as const
// On the app icon's navy, which is the plan card's heading in both themes.
export const ON_NAVY = { text: '#F1F5F9', quiet: '#B9C7DC' } as const

// The sky behind the signed-out screens, onboarding and the first finished workout: top, middle, page.
export const SKY = { light: ['#A9D8F7', '#D6ECFB'], dark: ['#14305A', '#112448'] } as const
// The light the mascot stands in and the shadow under him: `lift` as he holds the bar on the finish
// page, `welcome` under the larger one who jumps in on the first screen.
export const MASCOT_LIGHT = { light: { color: '#FFFFFF', opacity: 0.6 }, dark: { color: '#22B8CF', opacity: 0.2 } } as const
export const MASCOT_SHADOW = { light: { color: '#143C6E', lift: 0.22, welcome: 0.3 }, dark: { color: '#000000', lift: 0.5, welcome: 0.55 } } as const
// The dust he throws up on his way in.
export const MASCOT_DUST = { light: { color: '#5C86B4', opacity: 0.6 }, dark: { color: '#96C3DC', opacity: 0.45 } } as const
// The light behind the barbell.
export const BAR_LIGHT = { light: { color: '#FFFFFF', opacity: 0.75 }, dark: { color: '#22B8CF', opacity: 0.22 } } as const
// A call to action that cannot be pressed yet, on the sky: the muted surface is lost there.
export const QUIET_PILL = { light: '#E8EEF6', dark: '#1A2744' } as const

// The gym screen's plates and the bar they stand on. `onFelt` is the ink on teal and cream felt,
// `onBlue` on the blue; `mark` is the sixty marks round the rim.
export const PLATE = {
  onFelt: '#0B1B33', onBlue: '#FFFFFF', mark: '#F1E7D2',
  // The pocket behind a number being typed, filled while the next key replaces it.
  typed: 'rgba(241,231,210,0.34)',
  light: { text: '#0F172A', quiet: '#334A6B', on: '#0F172A', ghost: '#6E93B6', fill: 'rgba(255,255,255,0.75)', bar: '#2C4488', line: 'rgba(20,60,110,0.14)' },
  dark: { text: '#F1F5F9', quiet: '#B9C7DC', on: '#F1F5F9', ghost: '#5F83B3', fill: 'rgba(20,48,90,0.6)', bar: '#6C86C8', line: 'rgba(148,190,235,0.16)' },
} as const
// A superset's two lifts, told apart by their plates' colours: the rings of the sets to come and the
// letter by the name. Each stands 3:1 off the sky and carries the page's inverse ink.
export const MEMBER = {
  light: { bright: '#08708A', blue: '#3F4FB8' },
  dark: { bright: '#3ED5EA', blue: '#9AA8FF' },
} as const
// The steel a bar is turned from, lit along its top: shade, body, light. `pip` is the middle of a set
// still to come, `spot` the light inside the current set's oval.
export const STEEL = {
  light: { light: '#8BA0DC', body: '#4A62B4', shade: '#263A7E', pip: '#EAF1FA', spot: 'rgba(255,255,255,0.34)' },
  dark: { light: '#C9DBF6', body: '#8AA6D6', shade: '#48639A', pip: '#0F2444', spot: 'rgba(148,190,235,0.12)' },
} as const

// An upright pole, lit from one side as the rack's plates are: edge, shine, body, far edge.
export const POLE = {
  light: ['#8FA3BB', '#FDFEFF', '#DBE5EF', '#93A7BF'],
  dark: ['#6F86A8', '#EAF7FF', '#B8CBE4', '#6F86A8'],
} as const
export const POLE_STOPS = [0, 0.38, 0.6, 1] as const

// The round buttons beside the main button.
export const ROUND_BUTTON = { light: 'rgba(14,60,110,0.08)', dark: 'rgba(148,190,235,0.14)' } as const

// The toast: a navy pill over the page in both themes, with its own inks.
export const TOAST = { light: '#0F172A', dark: '#24385F', ink: '#FFFFFF', quiet: '#C3D0E4', act: '#7AE7FD' } as const

// An exercise's movement as How to shows it: the photos lie in the sky and take its colours. `tint`
// is the one switch: false leaves the photos their own colours. `fade` is what the picture's top and
// bottom run into where it cannot be masked.
export const MOTION_SKY = {
  tint: true,
  light: { sky: ['#8FC6EE', '#D9ECFA'], fade: ['#BCE0F8', '#DCEEFB'], gloss: 'rgba(255,255,255,0.2)', badge: 'rgba(255,255,255,0.8)', card: 'rgba(14,116,152,0.12)' },
  dark: { sky: ['#2A5EA0', '#16294B'], fade: ['#15305A', '#122750'], gloss: 'transparent', badge: 'rgba(10,24,50,0.65)', card: '#15294C' },
} as const
