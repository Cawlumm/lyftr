import { storage } from './storage'

// The mascot's entrance is the heaviest thing on the first screen a signed-out person sees. If it ever
// took the app down, it would do so at every start, with no way past it. So a start is counted before it
// plays and forgotten when it is over: twice without an end, and this device gets the quick jump.
const KEY = 'entrance_unfinished'
const LIMIT = 2

const unfinished = () => storage.get(KEY).then((v) => Number(v) || 0)

/** False where it has not come to its end twice, or where that cannot be read. */
export const entranceMayPlay = (): Promise<boolean> => unfinished().then((n) => n < LIMIT, () => false)

export const entranceStarted = () => unfinished().then((n) => storage.set(KEY, String(n + 1))).catch(() => {})

export const entranceEnded = () => storage.remove(KEY).catch(() => {})
