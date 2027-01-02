import { useTheme } from '../../theme/useTheme'

// The only colours of the body picture: resting, the main muscle, one that helps, and, where muscles are
// compared by their sets, the four oranges from least to most.
const TONES = {
  light: { rest: '#bac4d1', also: '#fbb98a', main: '#f26a1b', steps: ['#fbcfae', '#f9b384', '#f58a48', '#dd540c'] },
  dark: { rest: '#62718c', also: '#ecae88', main: '#ff7a2b', steps: ['#9c634a', '#b96a42', '#e67a38', '#ff9a55'] },
} as const

export const BODY_STEPS = TONES.light.steps.length

export const useBodyTone = () => TONES[useTheme().isDark ? 'dark' : 'light']
