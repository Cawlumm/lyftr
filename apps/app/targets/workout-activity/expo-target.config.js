// The widget extension that draws the running workout on the lock screen and in the Dynamic
// Island. Read docs/guides/live-activity.md before changing anything here.
/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: 'widget',
  name: 'WorkoutActivity',
  displayName: 'Lyftr',
  bundleIdentifier: '.workout-activity',
  // Buttons in a Live Activity need iOS 17. The app itself stays on Expo's minimum.
  deploymentTarget: '17.0',
  // The brand's cyan, as packages/shared/src/theme/tokens.ts has it; Color("accent") in the Swift.
  colors: { accent: { light: '#0891b2', dark: '#22d3ee' } },
}
