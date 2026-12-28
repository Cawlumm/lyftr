// Asking Apple or Google who somebody is: all the app knows about either is in this file and its
// .ios twin. Android has no way yet, so it offers neither. Which button shows is decided in
// components/account/SocialButtons.tsx.
import type { SocialProof, SocialProvider } from '@lyftr/shared'

/** The providers this build can ask, in the order their buttons stand. */
export const askable: readonly SocialProvider[] = []

/** A fresh sign-in with the provider; null when the person left it. */
export async function askProvider(_provider: SocialProvider): Promise<SocialProof | null> {
  return null
}
