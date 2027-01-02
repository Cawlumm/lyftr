import { useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { BookOpen, Play, Plus, Trash2 } from '../../../src/components/ui/icons'
import {
  dayLabel, isDayStartable, nextPlannedDay, sessionTitle, uiMessage, useTranslation, type Program, type ProgramDay, type UiMessage,
} from '@lyftr/shared'
import { AppText, Button, ConfirmSheet, EmptyState, ErrorState, linkProps, PageHeader, Screen, Skeleton } from '../../../src/components/ui'
import { edgeBleed } from '../../../src/components/ui/ContentColumn'
import { workingSets } from '../../../src/components/dashboard/week'
import { useTabBarInset } from '../../../src/components/shell/barLayout'
import { BarRow, IconRow } from '../../../src/components/workouts/StartRows'
import { haptic } from '../../../src/lib/haptics'
import { client, useWorkoutSession } from '../../../src/lib/lyftr'
import { usePendingUploads } from '../../../src/lib/pendingUploads'
import { startEmptyWorkout, startProgramDay } from '../../../src/lib/startProgramDay'
import { useWeekPrograms } from '../../../src/shop/fit'

const NONE: Program[] = []

// Quiet and never cut: the days under it are what is tapped.
const ProgramName = ({ name }: { name: string }) => <AppText variant="bodySemibold" color="secondary" headingLevel={2}>{name}</AppText>

// Every way to start one: the days of the program you follow with the next one first, an empty one,
// then the days of any other program. One already running is offered first, and nothing starts over it.
export default function StartWorkout() {
  const barInset = useTabBarInset()
  const { t } = useTranslation()
  const session = useWorkoutSession((s) => s.session)
  const cancelSession = useWorkoutSession((s) => s.cancelSession)
  const pending = usePendingUploads()
  const [listed, setListed] = useState<Program[] | null>(null)
  // A UiMessage, not its sentence, so the banner follows a live language switch.
  const [error, setError] = useState<UiMessage | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const [discarding, setDiscarding] = useState(false)
  // As this week has them, where one of its weeks is changed.
  const { programs: thisWeek } = useWeekPrograms(listed ?? NONE)
  const programs = listed && thisWeek
  const ticked = session?.exercises.reduce((n, e) => n + e.sets.filter((s) => s.completed).length, 0) ?? 0

  useEffect(() => {
    let live = true
    client.programAPI
      .list({ limit: 100 })
      .then((rows) => { if (live) setListed(rows ?? []) })
      .catch((err) => { if (live) setError({ key: 'errors.unknown', cause: err }) })
    return () => { live = false }
  }, [retryKey])

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/workouts'))
  const start = (begin: () => void) => {
    haptic.commit()
    begin()
    router.push('/workouts/active')
  }

  const next = nextPlannedDay(programs ?? [], pending.map((e) => e.payload))
  const others = (programs ?? []).filter((p) => p.id !== next?.program.id)

  // From the next day round to the one before it: the order they are done in.
  const inOrder = (program: Program): ProgramDay[] => {
    const days = (program.days ?? []).filter(isDayStartable)
    const at = program.id === next?.program.id ? days.findIndex((d) => d.id === next.day.id) : 0
    return at > 0 ? [...days.slice(at), ...days.slice(0, at)] : days
  }
  const dayRows = (program: Program) => {
    const days = inOrder(program)
    // Nothing in it to start yet: the way to it instead.
    if (!days.length) return <IconRow icon={Plus} label={t('workouts.start.addDays', { name: program.name })} onPress={() => router.push(`/programs/${program.id}`)} />
    return days.map((day) => {
      const groups = workingSets(day.exercises)
      return (
        <BarRow
          key={day.id}
          label={dayLabel(day, day.order_index)}
          lead={day.id === next?.day.id}
          tag={day.id === next?.day.id ? t('workouts.start.next') : undefined}
          groups={groups}
          spoken={`${t('common.count.exercises', { count: groups.length })}, ${t('common.count.sets', { count: groups.reduce((a, b) => a + b, 0) })}`}
          onPress={() => start(() => startProgramDay(program, day))}
        />
      )
    })
  }

  return (
    <Screen maxWidth="medium">
      <ScrollView style={edgeBleed.style} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: 32 + barInset }}>
        <PageHeader back={{ onPress: goBack, label: t('common.goBack') }} title={t('workouts.start.title')} />

        {session ? (
          <View className="mt-3 gap-1">
            <AppText variant="body" color="secondary">{t('train.running', { name: sessionTitle(session) })}</AppText>
            <Button size="pill" title={t('workouts.start.resume')} onPress={() => router.push('/workouts/active')} />
            <Button variant="ghost" title={t('workouts.start.discard')} onPress={() => setDiscarding(true)} />
          </View>
        ) : null}

        {next ? (
          <View className="mt-4">
            <ProgramName name={next.program.name} />
            {dayRows(next.program)}
          </View>
        ) : null}
        {/* Not over an error: that would say both that the load failed and that there are none. */}
        {!programs && !error ? <View className="mt-4 gap-3"><Skeleton width={180} height={26} /><Skeleton height={56} /><Skeleton height={56} /><Skeleton height={56} /></View> : null}
        {error ? (
          <View className="mt-4">
            <ErrorState size="section" title={t('programs.list.loadFailed')} message={uiMessage(error)} onRetry={() => { setError(null); setRetryKey((k) => k + 1) }} />
          </View>
        ) : null}
        {programs?.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            pose="mascotBoard"
            title={t('home.next.freeTitle')}
            subtitle={t('home.next.freeHint')}
            action={(
              <View className="gap-1">
                <Button size="pill" icon={Play} title={t('train.empty')} onPress={() => start(startEmptyWorkout)} />
                <Button variant="ghost" title={t('workouts.start.createFirst')} link={linkProps('/programs/new', () => router.navigate('/programs/new'))} />
              </View>
            )}
          />
        ) : (
          <View className={next ? '' : 'mt-3'}>
            <IconRow icon={Plus} label={t('train.empty')} onPress={() => start(startEmptyWorkout)} />
          </View>
        )}

        {others.map((p) => (
          <View key={p.id} className="mt-7">
            <ProgramName name={p.name} />
            {dayRows(p)}
          </View>
        ))}
      </ScrollView>

      <ConfirmSheet
        open={discarding}
        icon={Trash2} destructive
        title={t('gym.discard.title')}
        message={ticked ? t('gym.discard.message', { count: ticked }) : t('gym.discard.nothing')}
        confirmLabel={t('gym.discard.confirm')} cancelLabel={t('workouts.active.keepGoing')}
        onConfirm={() => { setDiscarding(false); cancelSession() }}
        onCancel={() => setDiscarding(false)}
      />
    </Screen>
  )
}
