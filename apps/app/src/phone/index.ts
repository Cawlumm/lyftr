import type { Phone } from '@lyftr/shared'
import { createPhone } from '@lyftr/shared/src/phone/client'
import Constants from 'expo-constants'
import '@lyftr/shared/src/phone/marker'
import { expoSource } from './expoDriver'
import { photoFiles } from './photoFiles'

// The phone's own database. Whether it is ever opened is lib/lyftr's to say (the phone switch).
export const phone: Phone | null = createPhone({
  source: expoSource,
  photoFiles,
  // 268 KB, read when an exercise is first asked for, not at every start.
  catalogue: () => (require('../../assets/exercises.json') as typeof import('../../assets/exercises.json')).exercises,
  version: Constants.expoConfig?.version ?? '',
})
