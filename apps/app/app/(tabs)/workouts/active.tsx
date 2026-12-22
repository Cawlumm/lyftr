import { useEffect, useRef } from 'react'
import { Pressable, View } from 'react-native'
import { router, useNavigation } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { Dumbbell } from '../../../src/components/ui/icons'
import { AppText, Screen } from '../../../src/components/ui'
import { WEB_BUTTON, interactive } from '../../../src/components/ui/interaction'
import { Sky } from '../../../src/components/ui/Sky'
import { GymModeWorkout } from '../../../src/components/workouts/GymModeWorkout'
import { useSettingsStore, useTrainingHistory, useWorkoutSession } from '../../../src/lib/lyftr'
import { useFirstFinish } from '../../../src/lib/firstFinish'
import { markRedirectedStack, resetTabToRoot } from '../../../src/lib/tabStacks'
import { useTheme } from '../../../src/theme/useTheme'

export default function ActiveWorkout() {
  const { t } = useTranslation()
  const session = useWorkoutSession((s) => s.session)
  const openGym = useWorkoutSession((s) => s.openGym)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const { colors } = useTheme()

  useEffect(() => {
    fetchSettings()
  }, [fetchSettings])

  // The help a first workout gets. Asked for here too: a workout can be opened without Home, whose
  // list is what usually answers it.
  useEffect(() => {
    if (useTrainingHistory.getState().finished === null) void useTrainingHistory.getState().refresh()
  }, [])

  // After the stacks have reported their state to the tabs.
  const navigation = useNavigation()
  useEffect(() => {
    const id = setTimeout(() => markRedirectedStack(navigation.getParent(), 'workouts'), 0)
    return () => clearTimeout(id)
  }, [navigation])

  useEffect(() => {
    if (session) openGym()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A finished first workout is left by a page opened over it (leaveFinishedWorkout). When that page is
  // left, this screen has nothing more to show, so the tab goes back to its list. Not sooner: building
  // and fetching the list would cost the finish page frames. Only after that page: a workout discarded
  // from the Start page also ends out of sight, and the person is in the middle of that page.
  const firstDone = useFirstFinish((s) => s.finish !== null)
  const covered = useRef(false)
  const ended = !session
  if (ended && firstDone) covered.current = true
  useEffect(() => {
    if (ended && (firstDone || !covered.current)) return
    if (ended) navigation.getParent()?.dispatch(resetTabToRoot('workouts') as never)
    covered.current = false
  }, [ended, firstDone, navigation])

  // The workout is drawn HERE (inside this tab screen), not at the root, so its bottom:0 sits above
  // the tab bar and you can still tap other tabs to leave a running session.
  if (session) return <GymModeWorkout />

  // The page that is about to open over this one starts under the same sky, and keeps it while leaving.
  // A finished or discarded workout falls back to a neutral surface while this screen is leaving:
  // react-native-screens freezes its snapshot at router.replace() time.
  if (firstDone || covered.current) return <View className="flex-1 bg-surface-base"><Sky tall /></View>
  return (
    <Screen maxWidth="medium">
      <View className="flex-1 items-center justify-center gap-3 py-20">
        <View className="h-12 w-12 items-center justify-center rounded-xl border border-surface-border bg-surface-muted">
          <Dumbbell size={24} color={colors.txMuted} />
        </View>
        <AppText variant="bodySemibold">{t('workouts.active.noWorkout.title')}</AppText>
        <AppText variant="caption" color="muted">{t('workouts.active.noWorkout.hintTab')}</AppText>
        <Pressable onPress={() => router.replace('/workouts')} accessibilityRole={WEB_BUTTON} className={`mt-2 min-h-11 justify-center rounded-full bg-cta px-5 py-2.5 active:scale-95 ${interactive('hover:bg-cta-hover')}`}>
          <AppText variant="bodySemibold" className="text-cta-ink">{t('workouts.active.noWorkout.goWorkouts')}</AppText>
        </Pressable>
      </View>
    </Screen>
  )
}
