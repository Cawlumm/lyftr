// The goal pages' own colours, from the approved sketch. Light and dark where a surface changes.
export const INK = '#0f172a'
export const VIOLET = '#6a3df0'
/** The climb's header on a dark page: the full violet is the brightest thing there. */
export const VIOLET_NIGHT = '#4a2bb0'
export const VIOLET_PALE = '#efe9ff'
export const TEAL_BAR = '#0ba3ba'
export const CYAN = '#38d8fb'
export const CYAN_EDGE = '#16a5c6'
export const GOLD = '#ffc53d'
export const GOLD_EDGE = '#d99a1e'
export const NAVY = '#0d1636'
export const LILAC = '#a68bff'
export const GREEN = '#0f7a57'
export const GREEN_EDGE = '#075e43'

export const tones = (isDark: boolean) => isDark
  ? {
    sky: ['#123049', '#0f2438', '#0c1a2b'] as const,
    figure: '#17324a',
    mint: '#0d3b2c',
    mintInk: '#a7f3d0',
    edge: '#334155',
    card: '#1e293b',
    track: '#273449',
    pick: '#2b2160',
    pickInk: '#d6c9ff',
    goalBar: '#64748b',
    goalPost: '#8ea2d8',
  }
  : {
    sky: ['#8fd0f7', '#d9f0fd', '#eef8fe'] as const,
    figure: '#d9f0fd',
    mint: '#c9f5e4',
    mintInk: '#065f46',
    edge: '#dbe4ee',
    card: '#ffffff',
    track: '#e4ebf3',
    pick: VIOLET_PALE,
    pickInk: '#5326d6',
    goalBar: '#d7e0ea',
    goalPost: '#24376f',
  }
