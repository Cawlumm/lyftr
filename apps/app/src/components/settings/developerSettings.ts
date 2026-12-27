import type { ComponentType } from 'react'

// Build-time dev tool, so `__DEV__` (Metro folds it to false in release and web-export builds and drops
// the require, taking the group and its strings with it); not a runtime server flag like demo_mode.
export const DeveloperSettings: ComponentType | null = __DEV__
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ? require('./DeveloperSettingsGroup').DeveloperSettingsGroup
  : null
