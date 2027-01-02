import type { ReactNode } from 'react'

/** The phone app has every page in it, so there none can fail to arrive. See PageLoad.web.tsx. */
export const PageLoad = ({ children }: { children: ReactNode }) => <>{children}</>
