import { Stack } from 'expo-router'
import { useTheme } from '../../../src/theme/useTheme'

// Nested stack under the Progress button: its Training part. Body weight is its own stack. contentStyle pins the card
// background to the app surface so push transitions don't flash the platform
// default — same rationale as the workouts stack.
export default function ProgressLayout() {
  const { colors } = useTheme()
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.base },
      }}
    />
  )
}
