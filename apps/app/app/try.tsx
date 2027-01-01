import type { ComponentType } from 'react'
import { Redirect } from 'expo-router'

// The paid flow's switches. Dev only, as settings/developerSettings.ts is: Metro folds __DEV__ to
// false in a release or web export and leaves the require out.
const TryScreen: ComponentType | null = __DEV__
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ? require('../src/components/try/TryScreen').TryScreen
  : null

export default function TryRoute() {
  return TryScreen ? <TryScreen /> : <Redirect href="/" />
}
