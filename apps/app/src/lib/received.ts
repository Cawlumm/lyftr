import { useEffect, useRef } from 'react'
import { create } from 'zustand'

/** Counts the times something came from another phone of the account (phoneAccount.ts). */
const useCount = create(() => ({ count: 0 }))
export const tellReceived = () => useCount.setState((s) => ({ count: s.count + 1 }))

/** For a page that reads when it is shown: it reads again when something came while it is up. */
export function useOnReceived(read: () => unknown) {
  const count = useCount((s) => s.count)
  const seen = useRef(count)
  useEffect(() => {
    if (seen.current === count) return
    seen.current = count
    read()
  }, [count, read])
}

/** For what keeps itself in step whatever page is up. */
export const onReceived = (tell: () => void) => useCount.subscribe(tell)
