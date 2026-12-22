// Part of the app on a phone: nothing is downloaded there, and an import() can fail for want of a server
// to ask (Expo Go without dev mode), without a word. Read when it is first needed. The web has its own.
export const loadShow = async () => require('./EntranceShow') as typeof import('./EntranceShow')
