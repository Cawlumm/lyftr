/** The four things that can be asked of a week. */
export const KINDS = ['days', 'time', 'place', 'back'] as const
export type Kind = (typeof KINDS)[number]
