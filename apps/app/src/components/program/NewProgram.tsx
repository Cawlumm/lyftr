import { useEffect, useId, useState } from 'react'
import { Image, Pressable, ScrollView, View } from 'react-native'
import { router, type Href } from 'expo-router'
import {
  dayOfWorkout, editableProgram, formatDay, emptyProgram, programRequest, useAsyncAction, useTranslation, workoutDay,
  type EditDay, type Program,
} from '@lyftr/shared'
import { Alert, AppText, Button, PageHeader, Screen, Sheet, SheetHead, interactive } from '../ui'
import { edgeBleed } from '../ui/ContentColumn'
import { ChevronRight } from '../ui/icons'
import { NumberLine } from '../ui/NumberLine'
import type { NumberRule } from '../ui/numberRule'
import { orAway, PadFoot, PadScroll, usePad } from '../ui/Pad'
import { SheetPill } from '../ui/SheetPill'
import { OBJECT_IMAGES } from '../ui/objects/images'
import type { ObjectKey } from '../ui/objects'
import { useTabBarInset } from '../shell/barLayout'
import { DAYS_OPTIONS, EXPERIENCE_OPTIONS, GOAL_OPTIONS } from '../onboarding/options'
import { PLACE_EQUIPMENT, placeOf, type Place } from '../onboarding/places'
import { ASSUMED } from '../onboarding/starterRequest'
import { client, useAuthStore, useSettingsStore } from '../../lib/lyftr'
import { keepCurrent, newIsCurrent } from '../../lib/currentProgram'
import { useCurrentServerUrl } from '../../lib/pendingUploads'
import { useTheme } from '../../theme/useTheme'
import { useRoutineGate } from '../../shop/useRoutineGate'
import { FreeRoutines } from '../pro/FreeCount'
import { PickSheet } from './PickSheet'
import { makeStarter } from './starter'

const DAYS_RULE: NumberRule = { step: 1, min: DAYS_OPTIONS[0], max: DAYS_OPTIONS[DAYS_OPTIONS.length - 1], mode: 'numeric' }

/** Where a new program comes from. Whichever it is, it opens on the program itself. */
export function NewProgram() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const barInset = useTabBarInset()
  const [programs, setPrograms] = useState<Program[] | null>(null)
  const [sheet, setSheet] = useState<'make' | 'copy' | 'workout' | null>(null)
  const fetchSettings = useSettingsStore((s) => s.fetch)

  useEffect(() => {
    void fetchSettings()
    // Without them there is nothing to copy, and the name of an empty one starts at 1.
    client.programAPI.list({ limit: 100 }).then((rows) => setPrograms(rows ?? []), () => {})
  }, [fetchSettings])

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/programs'))
  const show = (id: number) => router.replace(`/programs/${id}` as Href)

  // One at a time: a second tap while the first is out would make a second program.
  const create = useAsyncAction(async (name: string, days: EditDay[], notes: string, isCopy = false) => {
    if (isCopy) await keepCurrent(client)
    const made = await client.programAPI.create(programRequest({ id: 0, name, notes, created_at: '', current_day_index: 0, days }))
    if (!isCopy) await newIsCurrent(made)
    show(made.id)
  }, t('programs.form.createFailed'))

  const empty = () => {
    const { name, days } = emptyProgram(t('programs.new.numbered', { n: (programs?.length ?? 0) + 1 }))
    void create.run(name, days, '')
  }
  const copy = (program: Program) => {
    const from = editableProgram(program)
    void create.run(t('programs.page.copyName', { name: from.name }), from.days.map((d) => ({ ...d, id: undefined })), from.notes ?? '', true)
  }
  const fromWorkout = async (id: number) => {
    const workout = await client.workoutAPI.get(id)
    await create.run(workout.name, [dayOfWorkout(workout)], '')
  }
  const pickWorkout = useAsyncAction(fromWorkout, t('programs.form.createFailed'))

  const copies = async () => (programs ?? []).map((p) => ({ key: `${p.id}`, title: p.name, onPress: () => copy(p) }))
  const workouts = async () => ((await client.workoutAPI.list({ limit: 30 })) ?? []).map((w) => ({
    key: `${w.id}`, title: w.name, sub: formatDay(workoutDay(w), 'weekdayMonthDay'), onPress: () => { void pickWorkout.run(w.id) },
  }))

  const row = (object: ObjectKey, title: string, sub: string, onPress: () => void) => (
    <Pressable
      key={object}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${sub}`}
      disabled={create.busy || pickWorkout.busy}
      onPress={onPress}
      className={`min-h-[68px] flex-row items-center gap-3 border-b border-surface-border py-2 active:opacity-60 ${interactive('hover:opacity-80', { inset: true })}`}
    >
      <Image source={OBJECT_IMAGES[object]} accessible={false} aria-hidden style={{ width: 50, height: 50 }} resizeMode="contain" />
      <View className="min-w-0 flex-1">
        <AppText variant="subheading">{title}</AppText>
        <AppText variant="caption">{sub}</AppText>
      </View>
      <ChevronRight size={17} color={colors.txMuted} />
    </Pressable>
  )

  // Every row here makes a new program. Past the limit it opens the Pro page instead.
  const gate = useRoutineGate()
  const openMake = () => gate(() => setSheet('make'), true)
  const openCopy = () => gate(() => setSheet('copy'))
  const openWorkout = () => gate(() => setSheet('workout'))
  const makeEmpty = () => gate(empty)
  const close = () => setSheet(null)
  const message = create.error || pickWorkout.error
  const names = (programs ?? []).map((p) => p.name).join(', ')
  const rows = [
    row('calendar-check', t('programs.new.make'), t('programs.new.makeHint'), openMake),
    programs?.length ? row('plates', t('programs.new.copy'), names, openCopy) : null,
    row('barbell', t('programs.new.fromWorkout'), t('programs.new.fromWorkoutHint'), openWorkout),
    row('barbell-empty', t('programs.new.empty'), t('programs.new.emptyHint'), makeEmpty),
  ]

  return (
    <Screen maxWidth="medium">
      <ScrollView style={edgeBleed.style} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: 32 + barInset }}>
        <View className="mb-2">
          <PageHeader back={{ onPress: goBack, label: t('common.goBack') }} title={t('programs.newProgram')} />
        </View>
        {message ? <Alert variant="error" size="compact" className="mb-3">{message}</Alert> : null}
        {rows}
        <FreeRoutines routines={programs} className="mt-5" />
      </ScrollView>

      {sheet === 'make' ? <MakeSheet onClose={close} onMade={show} /> : null}
      <PickSheet open={sheet === 'copy'} title={t('programs.new.copy')} load={copies} empty={t('programs.page.noOther')} failed={t('programs.page.programsFailed')} onClose={close} />
      <PickSheet open={sheet === 'workout'} title={t('programs.new.fromWorkout')} load={workouts} empty={t('programs.new.noWorkouts')} failed={t('programs.new.workoutsFailed')} onClose={close} />
    </Screen>
  )
}

// The four questions of the start, with what was answered then already picked.
function MakeSheet({ onClose, onMade }: { onClose: () => void; onMade: (id: number) => void }) {
  const { t } = useTranslation()
  const titleId = useId()
  const settings = useSettingsStore((s) => s.settings)
  const owner = `${useAuthStore((s) => s.user?.id)}@${useCurrentServerUrl()}`
  const [goal, setGoal] = useState(() => GOAL_OPTIONS.find((o) => o.value === settings.goal)?.value ?? ASSUMED.goal)
  const [experience, setExperience] = useState(() => EXPERIENCE_OPTIONS.find((o) => o.value === settings.experience)?.value ?? ASSUMED.experience)
  const [days, setDays] = useState(() => String(settings.days_per_week || ASSUMED.days_per_week))
  const [place, setPlace] = useState<Place>(() => placeOf(settings.equipment) ?? 'none')
  // An own list is offered as it stands; a preset replaces it.
  const places: Place[] = ['gym', 'dumbbells', 'none', ...(placeOf(settings.equipment) === 'custom' ? ['custom' as const] : [])]
  const save = useSettingsStore((s) => s.update)
  const pad = usePad(['days'])

  const make = useAsyncAction(async () => {
    const perWeek = Math.min(DAYS_RULE.max, Math.max(DAYS_RULE.min, Math.round(Number(days) || ASSUMED.days_per_week)))
    const equipment = place === 'custom' ? settings.equipment ?? [] : [...PLACE_EQUIPMENT[place]]
    const program = await makeStarter(owner, { goal, experience, days_per_week: perWeek, equipment })
    // Kept, as an answer at the start is: the workout asks who is new. The plan is made either way.
    const kept = {
      ...(goal !== settings.goal && { goal }),
      ...(experience !== settings.experience && { experience }),
      ...(perWeek !== settings.days_per_week && { days_per_week: perWeek }),
      ...(place !== placeOf(settings.equipment) && { equipment }),
    }
    if (Object.keys(kept).length) save(kept).catch(() => {})
    await newIsCurrent(program)
    onClose()
    onMade(program.id)
  }, t('programs.form.createFailed'))
  const build = () => { void make.run() }

  return (
    <Sheet open onClose={orAway(pad, onClose)} labelledBy={titleId}>
      <SheetHead title={t('programs.new.make')} titleId={titleId} onClose={onClose} />
      <PadScroll pad={pad} style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
        <View className="gap-2 px-[22px] pb-2">
          <AppText variant="bodySemibold">{t('onboarding.goal.title')}</AppText>
          <View className="flex-row flex-wrap gap-2" role="group" aria-label={t('onboarding.goal.title')}>
            {GOAL_OPTIONS.map((o) => <SheetPill key={o.value} label={t(o.labelKey) as string} selected={goal === o.value} onPress={() => setGoal(o.value)} />)}
          </View>
          <AppText variant="bodySemibold" className="mt-2">{t('onboarding.days.title')}</AppText>
        </View>
        <NumberLine rule={DAYS_RULE} value={days} onChange={setDays} name={t('onboarding.days.title')} unit={t('programs.new.daysUnit')} pad={pad} id="days" size={32} />
        <View className="gap-2 px-[22px] pt-2">
          <AppText variant="bodySemibold">{t('onboarding.experience.title')}</AppText>
          <View className="flex-row flex-wrap gap-2" role="group" aria-label={t('onboarding.experience.title')}>
            {EXPERIENCE_OPTIONS.map((o) => <SheetPill key={o.value} label={t(o.labelKey) as string} selected={experience === o.value} onPress={() => setExperience(o.value)} />)}
          </View>
          <AppText variant="bodySemibold" className="mt-2">{t('onboarding.where.title')}</AppText>
          <View className="flex-row flex-wrap gap-2" role="group" aria-label={t('onboarding.where.title')}>
            {places.map((p) => <SheetPill key={p} label={t(`onboarding.answers.gear.${p}`) as string} selected={place === p} onPress={() => setPlace(p)} />)}
          </View>
          {make.error ? <Alert variant="error" size="compact" className="mt-1">{make.error}</Alert> : null}
        </View>
      </PadScroll>
      <PadFoot pad={pad} title={t('programs.new.build')} onPress={build} loading={make.busy} />
    </Sheet>
  )
}
