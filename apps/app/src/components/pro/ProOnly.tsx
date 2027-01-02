// The pages of Pro, reached by a link or a kept route: only where Pro is offered.
import type { ReactNode } from 'react'
import { Redirect } from 'expo-router'
import { goesOn } from '@lyftr/shared'
import { useAccess } from '../../shop'
import { useWarmPro } from '../../shop/warmPro'

const useNothing = (): boolean | null => false

/** `useBegun`: whether this person already uses it, null while that is read. The same hook at every draw. */
export function ProOnly({ children, useBegun = useNothing }: { children: ReactNode; useBegun?: () => boolean | null }) {
  const access = useAccess()
  const begun = useBegun()
  // Each of them leads on to the Pro page for who has not got it.
  useWarmPro(access.shop && access.pro === false)
  if (access.closed && begun === null) return null
  return goesOn(access, !!begun) ? <>{children}</> : <Redirect href="/" />
}
