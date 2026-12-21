// The four domain washes of an option row (muscle, strength, weight, habit) and the tint each
// takes in either theme. Design tokens of the onboarding art, in one place so a row never
// carries a colour of its own. `wash` is the row's end-of-gradient tint, `fill` its selected body.
export type Hue = 'peach' | 'sky' | 'mint' | 'butter'

export const HUES: Record<Hue, { light: { wash: string; fill: string }; dark: { wash: string; fill: string } }> = {
  peach: { light: { wash: '#F9B08A', fill: '#FDE0D0' }, dark: { wash: '#6B3420', fill: '#3A2A2E' } },
  sky: { light: { wash: '#93C7F7', fill: '#E0EFFD' }, dark: { wash: '#1E4C86', fill: '#1B3558' } },
  mint: { light: { wash: '#86DDB6', fill: '#DDF5EA' }, dark: { wash: '#15604A', fill: '#163F40' } },
  butter: { light: { wash: '#F7CF5E', fill: '#FCEFC4' }, dark: { wash: '#7A5E12', fill: '#3A3520' } },
}

// The sky behind the signed-out screens, onboarding and the first finished workout: top, middle, page.
export const SKY = { light: ['#A9D8F7', '#D6ECFB'], dark: ['#14305A', '#112448'] } as const
// The light behind the barbell.
export const BAR_LIGHT = { light: { color: '#FFFFFF', opacity: 0.75 }, dark: { color: '#22B8CF', opacity: 0.22 } } as const
// A call to action that cannot be pressed yet, on the sky: the muted surface is lost there.
export const QUIET_PILL = { light: '#E8EEF6', dark: '#1A2744' } as const
