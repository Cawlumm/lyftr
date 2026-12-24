import type { Phone } from '@lyftr/shared'
import { createPhone } from '@lyftr/shared/src/phone/client'
import Constants from 'expo-constants'
import '@lyftr/shared/src/phone/marker'
import list from '../../assets/exercises.json'
import { expoSource } from './expoDriver'

// The phone's own database. Whether it is ever opened is lib/lyftr's to say (the phone switch).
export const phone: Phone | null = createPhone({
  source: expoSource,
  catalogue: list.exercises,
  version: Constants.expoConfig?.version ?? '',
})
