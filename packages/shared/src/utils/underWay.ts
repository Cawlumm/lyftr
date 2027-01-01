// What has been begun and not answered yet: requests, renewed sessions, writes to the phone. Whoever
// would end the JavaScript waits for it (apps/app/src/lib/newZone.ts): a session renewed on the server
// and not stored here yet would be a sign-out.
let count = 0

export function underWay<T>(work: T): T {
  if (typeof (work as { then?: unknown } | null)?.then !== 'function') return work
  count++
  const over = () => { count-- }
  ;(work as unknown as Promise<unknown>).then(over, over)
  return work
}

export const anyUnderWay = (): boolean => count > 0
