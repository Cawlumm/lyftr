import { Stack } from 'expo-router'
import { useTheme } from '../../src/theme/useTheme'

// Which screen a signed-out user lands on is declared, not inherited from file ordering.
// When the (tabs) guard closes, expo-router sends the user to the first route in this
// group — and "first" is decided by `sortRoutes`, whose final tiebreak is route-name
// LENGTH (`a.route.length - b.route.length`), not alphabetical. 'login' only wins today
// because it is shorter than 'register'; adding an `sso.tsx` would silently make that the
// landing screen. `anchor` pins it (expo-router v6's name for initialRouteName): the welcome
// screen, which also sits under /login and /register so Back returns to it.
export const unstable_settings = { anchor: 'welcome' }

export default function AuthLayout() {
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
