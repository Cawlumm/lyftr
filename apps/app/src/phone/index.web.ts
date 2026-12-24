import type { Phone } from '@lyftr/shared'

// The web has no data of its own: its origin is its server. Nothing of the phone folder may be
// imported here (phoneBundle.guard.test.ts).
export const phone: Phone | null = null
