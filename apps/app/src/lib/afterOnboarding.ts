import type { Href } from 'expo-router'
import { expectRedirectedStack } from './tabStacks'

// Where the app opens as onboarding ends, when that is not Home or the workout just started. The flow
// never navigates out of itself: the root layout's guard flips and redirects, and reads this then.
let next: Href | null = null

export const opensAfterOnboarding = (href: Href | null) => {
  next = href
  if (href) expectRedirectedStack(true)
}
export const afterOnboarding = (): Href => next ?? '/'
