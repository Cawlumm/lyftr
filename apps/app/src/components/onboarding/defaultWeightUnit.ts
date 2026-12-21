import type { WeightUnit } from './options'

// The unit the units step preselects: kilograms where the device's region measures in metric,
// pounds everywhere else (US, UK and unknown). `measurementSystem` is expo-localization's own
// field on a locale; the screen hands the first locale in.
export function defaultWeightUnit(locale: { measurementSystem?: string | null } | null | undefined): WeightUnit {
  return locale?.measurementSystem === 'metric' ? 'kg' : 'lbs'
}
