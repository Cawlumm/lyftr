import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { useTranslation, type Program } from '@lyftr/shared'
import { AppText, Button } from '../ui'
import { ArrowRight, Play } from '../ui/icons'
import { PRESS, TOUCH_MIN, interactive } from '../ui/interaction'
import { linkProps } from '../ui/link'
import type { ObjectKey } from '../ui/objects'
import { HUES } from '../ui/objects/hues'
import { haptic } from '../../lib/haptics'
import { startProgramDay } from '../../lib/startProgramDay'
import { useTheme } from '../../theme/useTheme'
import { objectForEquipment } from '../onboarding/options'
import { OptionObject } from '../onboarding/OptionObject'
import type { HomeNext } from './homeNext'
import { useBuildPlan } from './useBuildPlan'

const ANY_WORKOUT: ObjectKey = 'dumbbell'

const goStart = () => { haptic.select(); router.navigate('/workouts/start') }

// The card every state is drawn on: what it is about, one main button, one quiet way out of it.
function Frame({ label, title, hint, object, onTitle, primary, secondary, error }: {
  label: string
  title: string
  hint?: string
  object: ObjectKey
  /** Opens what the title names. */
  onTitle?: { href: string; label: string }
  primary: ReactNode
  secondary?: { title: string; onPress: () => void; disabled?: boolean }
  error?: string
}) {
  const { colors, isDark, accent } = useTheme()
  const heading = (
    <View className="flex-row items-center justify-between gap-3">
      <View className="min-w-0 flex-1">
        <AppText variant="title" headingLevel={2} className="text-[25px] leading-[31px]" numberOfLines={2}>{title}</AppText>
        {hint ? <AppText variant="body" color="secondary" className="mt-0.5 text-sm leading-5">{hint}</AppText> : null}
      </View>
      <OptionObject objectKey={object} size={88} />
    </View>
  )
  return (
    <View testID="home-next" className="overflow-hidden rounded-[20px] border border-surface-border bg-surface-raised p-[18px]">
      <LinearGradient
        pointerEvents="none"
        colors={[colors.raised, isDark ? HUES.sky.dark.fill : HUES.sky.light.fill]}
        locations={[0.3, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <AppText variant="subheading" className="text-[13px]" style={{ color: accent }}>{label}</AppText>
      {onTitle ? (
        <Pressable
          {...linkProps(onTitle.href, () => { haptic.select(); router.navigate(onTitle.href as never) })}
          accessibilityLabel={onTitle.label}
          className={`rounded-xl ${PRESS.card} ${interactive('hover:opacity-90')}`}
        >
          {heading}
        </Pressable>
      ) : heading}
      {error ? <AppText variant="body" color="error" role="alert" className="mt-2 text-sm leading-5">{error}</AppText> : null}
      <View className="mt-3 w-full max-w-md self-center">{primary}</View>
      {secondary ? (
        <Pressable
          onPress={secondary.onPress}
          disabled={secondary.disabled}
          accessibilityRole="button"
          style={{ minHeight: TOUCH_MIN, marginBottom: -8 }}
          className={`mt-1 items-center justify-center rounded-xl ${PRESS.control} ${interactive('hover:opacity-80')}`}
        >
          <AppText variant="bodySemibold" color="secondary" className="text-sm">{secondary.title}</AppText>
        </Pressable>
      ) : null}
    </View>
  )
}

// Home's one main button: the workout in progress, else the next one of the plan, else a plan to
// train by. Everything else a workout can start from is behind "Do something else".
export function NextWorkoutCard({ next, onBuilt }: { next: Exclude<HomeNext, { kind: 'failed' }>; onBuilt: (program: Program) => void }) {
  const { t } = useTranslation()
  const build = useBuildPlan(onBuilt)

  switch (next.kind) {
    case 'live':
      return (
        <Frame
          label={t('home.next.live')}
          title={next.name}
          object={ANY_WORKOUT}
          primary={<Button size="pill" icon={Play} title={t('home.header.resume')} onPress={() => { haptic.commit(); router.navigate('/workouts/active') }} />}
        />
      )
    case 'plan': {
      const { program, day, name, when } = next
      const exercises = day.exercises ?? []
      return (
        <Frame
          label={when}
          title={name}
          hint={t('common.count.exercises', { count: exercises.length })}
          object={objectForEquipment(exercises[0]?.exercise?.equipment)}
          onTitle={{ href: `/programs/${program.id}`, label: t('home.next.view', { name: program.name }) }}
          primary={(
            <Button
              size="pill"
              icon={Play}
              title={t('home.next.start')}
              accessibilityLabel={t('home.next.startNamed', { name })}
              onPress={() => { haptic.commit(); startProgramDay(program, day); router.navigate('/workouts/active') }}
            />
          )}
          secondary={{ title: t('home.next.other'), onPress: goStart }}
        />
      )
    }
    case 'build':
      return (
        <Frame
          label={t('home.build.label')}
          title={t('home.build.title')}
          hint={t(next.assumed ? 'home.build.hintAssumed' : 'home.build.hint')}
          object="calendar-check"
          error={build.error}
          primary={build.none
            ? <Button size="pill" title={t('home.next.browse')} trailingIcon={ArrowRight} onPress={() => router.navigate('/programs')} />
            : <Button size="pill" title={t('home.build.start')} trailingIcon={ArrowRight} loading={build.busy} loadingTitle={t('home.build.busy')} onPress={() => { haptic.commit(); void build.run() }} />}
          secondary={{ title: t('home.next.other'), onPress: goStart, disabled: build.busy }}
        />
      )
    case 'free':
      return (
        <Frame
          label={t('home.next.label')}
          title={t('home.next.freeTitle')}
          hint={t('home.next.freeHint')}
          object={ANY_WORKOUT}
          error={build.error}
          primary={<Button size="pill" icon={Play} title={t('home.next.freeStart')} onPress={() => { haptic.commit(); router.navigate('/workouts/start') }} />}
          secondary={next.canBuild && !build.none
            ? { title: t(build.busy ? 'home.build.busy' : 'home.build.start'), disabled: build.busy, onPress: () => { haptic.select(); void build.run() } }
            : { title: t('home.next.browse'), onPress: () => { haptic.select(); router.navigate('/programs') } }}
        />
      )
  }
}
