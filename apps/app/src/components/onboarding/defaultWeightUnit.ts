import type { WeightUnit } from './options'

interface DeviceLocale {
  measurementSystem?: string | null
  regionCode?: string | null
  languageTag?: string | null
}

// Where people weigh in pounds: the regions CLDR lists for the US system.
const POUND_REGIONS = ['US', 'LR', 'MM']

// "en" and "de" carry no region; the language's likeliest one ("US", "DE") stands in for it.
function regionOf({ regionCode, languageTag }: DeviceLocale): string | null {
  if (regionCode) return regionCode
  if (!languageTag) return null
  try {
    return new Intl.Locale(languageTag).maximize().region ?? null
  } catch {
    return null
  }
}

// The unit an account starts with. A phone says how its region measures; a browser never does
// (expo-localization answers null there), so the region decides. The UK's own system is not the US
// one, and its gyms use kilogram plates: only 'us' means pounds. Nothing known at all is pounds,
// the same as an account that never chose.
export function defaultWeightUnit(locale: DeviceLocale | null | undefined): WeightUnit {
  if (locale?.measurementSystem) return locale.measurementSystem === 'us' ? 'lbs' : 'kg'
  const region = locale ? regionOf(locale) : null
  return region === null || POUND_REGIONS.includes(region) ? 'lbs' : 'kg'
}
