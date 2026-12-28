import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation, type ActiveSession } from '@lyftr/shared'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useWorkoutSession } from '../../lib/lyftr'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { BAR, barBottom, TabBarInsetContext } from '../shell/barLayout'
import { Toast } from '../ui'
import { RotateCcw } from '../ui/icons'

// Said the moment a workout is discarded, over whatever page that leaves one on: waiting for a
// particular page, it turned up minutes later.
export function DiscardedToast() {
  const outcome = useWorkoutOutcome((s) => s.outcome)
  const running = useWorkoutSession((s) => s.session !== null)
  // A workout started since is not to be written over.
  if (outcome?.kind !== 'discarded' || running) return null
  return <Undo session={outcome.session} />
}

function Undo({ session }: { session: ActiveSession }) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const { lg: wide } = useBreakpoint()
  const clear = useWorkoutOutcome((s) => s.clear)
  const restore = useWorkoutSession((s) => s.restoreSession)
  return (
    // Above the floating bar, also from out here, where no tab says how much it covers.
    <TabBarInsetContext.Provider value={wide ? 0 : barBottom(insets.bottom) + BAR.height}>
      <Toast
        variant="default"
        icon={RotateCcw}
        title={t('workouts.toast.discarded')}
        description={t('workouts.toast.tapToUndo')}
        autoDismissMs={10_000}
        onPress={() => {
          restore(session)
          clear()
          router.push('/workouts/active')
        }}
        onDismiss={clear}
      />
    </TabBarInsetContext.Provider>
  )
}
