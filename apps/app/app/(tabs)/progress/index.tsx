import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, RefreshControl, ScrollView, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { FIRST_WORKOUTS, lifterQuip, uiMessage, useTranslation, weightShort, type UiMessage, type Workout } from '@lyftr/shared'
import { AppText, ErrorState, Screen, scrollBleed, Skeleton } from '../../../src/components/ui'
import { ConsistencyCard } from '../../../src/components/progress/ConsistencyCard'
import { MuscleCard } from '../../../src/components/progress/MuscleCard'
import { VolumeCard } from '../../../src/components/progress/VolumeCard'
import { ProgressHeader } from '../../../src/components/shell/TabHeader'
import { useTabBarInset } from '../../../src/components/shell/barLayout'
import { client, useAuthStore, useSettingsStore } from '../../../src/lib/lyftr'
import { useBreakpoint } from '../../../src/lib/useBreakpoint'
import { useDisplayUnit } from '../../../src/lib/useUnitKnown'
import { useTheme } from '../../../src/theme/useTheme'

// Progress, the Training part: how the training is going. These three were on Home.
export default function Training() {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const barInset = useTabBarInset()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const unit = useDisplayUnit()
  const userId = useAuthStore((s) => s.user?.id)

  const [workouts, setWorkouts] = useState<Workout[] | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [error, setError] = useState<UiMessage | null>(null)
  const load = useCallback(async () => {
    setNow(new Date())
    const rows = await client.workoutAPI.list({ limit: 84 })
    if (!Array.isArray(rows)) throw new Error('unreadable')
    setWorkouts(rows)
    setError(null)
  }, [])
  const first = useCallback(() => load().catch((cause) => setError({ key: 'errors.unknown', cause })), [load])
  useEffect(() => { fetchSettings(); void first() }, [fetchSettings, first])
  const focused = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focused.current) { focused.current = true; return }
    load().catch(() => {})
  }, [load]))
  const [pulling, setPulling] = useState(false)
  const onRefresh = async () => {
    setPulling(true)
    await load().catch(() => {})
    setPulling(false)
  }

  return (
    <Screen maxWidth={wide ? 'wide' : undefined}>
      <ScrollView
        style={scrollBleed}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 + barInset }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={onRefresh} tintColor={accent} colors={[accent]} />}
      >
        <View className="gap-5 py-4">
          <ProgressHeader part="training" />
          {workouts ? (
            <>
              {workouts.length >= FIRST_WORKOUTS ? <AppText variant="heading">{lifterQuip(userId ?? '')}</AppText> : null}
              <VolumeCard workouts={workouts} unit={unit} wUnit={weightShort(unit)} wide={wide} />
              <ConsistencyCard workouts={workouts} now={now} wide={wide} />
              <MuscleCard workouts={workouts} />
            </>
          ) : error ? (
            <ErrorState title={t('workouts.list.loadFailed')} message={uiMessage(error)} onRetry={() => { setError(null); void first() }} />
          ) : (
            // The cards' own shapes, so nothing moves when they arrive.
            <>
              <Skeleton height={220} radius={20} />
              <Skeleton height={180} radius={20} />
              <Skeleton height={320} radius={20} />
            </>
          )}
        </View>
      </ScrollView>
    </Screen>
  )
}
