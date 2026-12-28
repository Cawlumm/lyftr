import { Stack } from 'expo-router'
import { accountOffered } from '../../src/lib/lyftr'
import { MascotStage } from '../../src/components/auth/MascotStage'
import { useTheme } from '../../src/theme/useTheme'

// Which screen a signed-out user lands on is declared, not inherited from file ordering.
// When the (tabs) guard closes, expo-router sends the user to the first route in this
// group — and "first" is decided by `sortRoutes`, whose final tiebreak is route-name
// LENGTH (`a.route.length - b.route.length`), not alphabetical. 'login' only wins today
// because it is shorter than 'register'; adding an `sso.tsx` would silently make that the
// landing screen. `anchor` pins it (expo-router v6's name for initialRouteName): the welcome
// screen, which also sits under /login and /register so Back returns to it.
export const unstable_settings = { anchor: 'welcome' }

// The screens change at once and move their own content; the mascot walks from one to the next.
const SWAP = 'none' as const

export default function AuthLayout() {
  const { colors } = useTheme()
  return (
    <MascotStage>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: SWAP,
          contentStyle: { backgroundColor: colors.base },
        }}
      >
        <Stack.Protected guard={accountOffered} redirectTo="/welcome">
          <Stack.Screen name="account/sign-in" />
          <Stack.Screen name="account/create" />
          <Stack.Screen name="account/forgot" />
        </Stack.Protected>
      </Stack>
    </MascotStage>
  )
}
