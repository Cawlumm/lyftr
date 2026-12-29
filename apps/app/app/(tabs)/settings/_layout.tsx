import { Stack } from 'expo-router'
import { accountOffered, phoneData } from '../../../src/lib/lyftr'
import { useTheme } from '../../../src/theme/useTheme'

// Nested stack under Settings: list → name, email, password. Same shape and same reason as the
// workouts and weight stacks — contentStyle pins the card background to the app surface so
// the push transition doesn't flash the platform default.
export default function SettingsLayout() {
  const { colors } = useTheme()
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.base },
      }}
    >
      <Stack.Protected guard={accountOffered} redirectTo="/settings">
        <Stack.Screen name="account/index" />
        <Stack.Screen name="account/sign-in" />
        <Stack.Screen name="account/forgot" />
        <Stack.Screen name="account/password" />
        <Stack.Screen name="account/change-email" />
        <Stack.Screen name="account/change-password" />
      </Stack.Protected>
      {/* Backup files are the phone's own; the web and a build without the phone way have none. */}
      <Stack.Protected guard={!!phoneData}>
        <Stack.Screen name="backup" />
      </Stack.Protected>
    </Stack>
  )
}
