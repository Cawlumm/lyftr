import * as kit from './kit'

export type Kit = typeof kit

/** The figures and their list. On the phone they are part of the app. */
export const useKit = (): { kit: Kit | null; waiting: boolean } => ({ kit, waiting: false })
