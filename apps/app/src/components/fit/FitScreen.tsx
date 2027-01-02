// The week before and after one wish, and the choice to use it.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { router, useLocalSearchParams, type Href } from 'expo-router'
import {
  addDays, dayLabel, displayToLbs, plannedLifts, activeSessionExercisesForDay, formatDay, sanitizeNumericInput, todayStr, useTranslation, weekStartOf, weightShort, workoutDay,
  type ProgramDay,
} from '@lyftr/shared'
import { BENCH, DIP_BARS, PULL_UP_BAR, RACK } from '@lyftr/shared/src/pro/gear'
import { asPlanned, mostFewer } from '@lyftr/shared/src/pro/week'
import { keyOf, type Wish } from '@lyftr/shared/src/pro/types'
import { AppText, Button, ErrorState, FormPage, Loading, NumberField, SegmentedControl } from '../ui'
import { SheetPill } from '../ui/SheetPill'
import { useSettingsStore } from '../../lib/lyftr'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { useTheme } from '../../theme/useTheme'
import { openPro, useFree } from '../../shop/free'
import { previewOf, readFit, shorterTimes, useGear, useQueued, type FitData } from './data'
import { DayPreview } from './DayPreview'
import { named, startsLight } from './words'
import { agreeWeek, pastFree, useFitKept } from './store'
import { KINDS, type Kind } from './kinds'

const MINUTES = [30, 45, 60]
const GEAR = ['dumbbell', 'barbell', 'kettlebells', 'bands', 'cable', 'machine', BENCH, RACK, PULL_UP_BAR, DIP_BARS, 'e-z-curl-bar', 'medicine-ball', 'exercise-ball'] as const
const EXTRA = { [BENCH]: 'fit.bench', [RACK]: 'fit.rack', [PULL_UP_BAR]: 'fit.pullUpBar', [DIP_BARS]: 'fit.dipBars' } as const

export function FitScreen() {
  const { t } = useTranslation()
  const params = useLocalSearchParams<{ program?: string; kind?: string }>()
  const programId = Number(params.program)
  const kind: Kind = KINDS.find((k) => k === params.kind) ?? 'days'
  const settings = useSettingsStore((s) => s.settings)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const unit = useDisplayUnit()
  const wUnit = weightShort(unit)
  const gear = useGear()
  const queued = useQueued()
  const kept = useFitKept()
  const free = useFree()
  const { colors } = useTheme()

  const [data, setData] = useState<FitData | null>(null)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState<'no' | 'now' | 'failed'>('no')
  const [attempt, setAttempt] = useState(0)
  const [count, setCount] = useState<string | null>(null)
  const [minutes, setMinutes] = useState<number | null>(null)
  const [place, setPlace] = useState<string[]>([])
  const [heaviest, setHeaviest] = useState('')

  useEffect(() => { void fetchSettings() }, [fetchSettings])
  useEffect(() => {
    let gone = false
    setFailed(false)
    readFit(programId, gear, kind === 'place').then((d) => { if (!gone) setData(d) }, () => { if (!gone) setFailed(true) })
    return () => { gone = true }
    // The gear only shapes the made-up past, which need not be made again when it settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programId, kind, attempt, gear.weight_unit])

  const today = todayStr()
  const made = (wish: Wish) => previewOf(data!, wish, kept, queued, gear, settings, t)
  const most = data && kind === 'days' ? Math.min(4, mostFewer(made({}).left, today)) : 0
  const picked = Math.min(Number(count ?? most), most)

  const shorter = data && kind === 'time' ? shorterTimes(MINUTES, made) : null
  // The mildest one first: the person asks for less from there.
  const time = shorter?.times.find((m) => m === minutes) ?? shorter?.times.at(-1)

  const limit = Number(heaviest)
  const wish: Wish = kind === 'days' ? (picked > 0 ? { days: picked } : {})
    : kind === 'time' ? (time ? { minutes: time } : {})
      : kind === 'place' ? { place, ...(limit > 0 && unit && { upTo: { dumbbell: displayToLbs(limit, unit) } }) }
        : {}
  const preview = data && made(wish)
  const shown = preview ? preview.days.slice(0, preview.now).map((d) => named(d, preview.days, t)) : []

  // A week that comes out as planned is not a changed one.
  const same = !!preview && kind === 'place' && shown.length > 0 && asPlanned(preview.changes[0], shown)

  const leave = () => (router.canGoBack() ? router.back() : router.replace(`/programs/${programId}` as Href))
  const agree = async () => {
    if (!preview || same || saving === 'now') return
    // The third changed week is Pro's. No answer from the store is never a "no".
    if (pastFree(kept.weeks, today, free)) { openPro('week'); return }
    setSaving('now')
    try {
      await agreeWeek(programId, preview)
      leave()
    } catch {
      setSaving('failed')
    }
  }

  if (failed) {
    return <ErrorState size="page" title={t('fit.loadFailed')} message="" onRetry={() => setAttempt((n) => n + 1)} secondary={<Button title={t('common.goBack')} variant="secondary" onPress={leave} />} />
  }
  if (!data || !preview) return <Loading sky />

  const plan = data.program.days
  const covered = new Set(shown.flatMap((d) => d.covers))
  const planned = plan.filter((d) => covered.has(keyOf(d)))
  // What this week has behind it, counted as leftThisWeek counts the week.
  const monday = weekStartOf(addDays(today, 1))
  const trained = new Set([
    ...data.history.filter((w) => workoutDay(w) >= monday && workoutDay(w) <= today).map((w) => w.program_day_id),
    ...queued.filter((e) => e.payload.program_id === programId && workoutDay(e.payload as { started_at: string }) >= monday).map((e) => e.payload.program_day_id),
  ])
  const done = plan.filter((d) => trained.has(d.id) && !covered.has(keyOf(d)))
  const labelOf = (day: ProgramDay) => dayLabel(day, plan.indexOf(day))
  const sizeOf = (day: ProgramDay) => {
    const lifts = plannedLifts(activeSessionExercisesForDay(day))
    return [t('common.count.exercises', { count: lifts.length }), t('common.count.sets', { count: lifts.reduce((n, l) => n + l.sets, 0) })].join(' · ')
  }

  const notes = [
    ...(preview.changes.some((c) => c.stays) ? [t('fit.fresh')]
      : preview.more > 0 && preview.changes.some((c) => c.step) ? [] : [t('fit.until', { day: formatDay(preview.until, 'weekdayMonthDay') })]),
    ...(shown.filter((d) => d.once).length > 1 ? [t('fit.dayBetween')] : []),
    ...(preview.more > 0 && preview.changes.some((c) => c.step) ? [t('fit.more', { count: preview.more })] : []),
  ]

  return (
    <FormPage
      title={t(`fit.kinds.${kind}`)}
      fallback={`/programs/${programId}` as Href}
      {...(shorter && shown.length && !time ? { primary: { label: t('fit.leave'), onPress: leave } } : {
        primary: { label: t('fit.use'), onPress: () => { void agree() }, disabled: !shown.length || same || (kind === 'days' && picked < 1) || saving === 'now' },
        secondary: { label: t('fit.leave'), onPress: leave },
      })}
    >
      {preview.back && !preview.back.lifts ? <AppText variant="bodySemibold">{t('fit.easier')}</AppText> : null}
      {Object.keys(preview.wish).length > Object.keys(wish).length && !(shorter && !time) ? <AppText variant="body" color="secondary">{t('fit.added')}</AppText> : null}

      {/* With one answer there is nothing to pick. */}
      {kind === 'days' && most > 1 ? (
        <View className="gap-2" role="group" aria-label={t('fit.daysAsk')}>
          <AppText variant="bodySemibold">{t('fit.daysAsk')}</AppText>
          <SegmentedControl<string>
            value={String(picked)}
            onChange={setCount}
            options={Array.from({ length: most }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
          />
        </View>
      ) : null}

      {shorter && time ? (
        <View className="gap-2" role="group" aria-label={t('fit.timeAsk')}>
          <AppText variant="bodySemibold">{t('fit.timeAsk')}</AppText>
          <SegmentedControl<string>
            value={String(time)}
            onChange={(m) => setMinutes(Number(m))}
            options={shorter.times.map((m) => ({ value: String(m), label: t('fit.minutesShort', { count: m }) }))}
          />
        </View>
      ) : null}

      {kind === 'place' ? (
        <View className="gap-2">
          <AppText variant="bodySemibold">{t('fit.placeAsk')}</AppText>
          <View className="flex-row flex-wrap gap-2" role="group" aria-label={t('fit.placeAsk')}>
            {GEAR.map((g) => (
              <SheetPill
                key={g}
                label={g in EXTRA ? t(EXTRA[g as keyof typeof EXTRA]) : t(`exercises.equipment.${g as 'dumbbell'}`)}
                selected={place.includes(g)}
                onPress={() => setPlace((p) => (p.includes(g) ? p.filter((x) => x !== g) : [...p, g]))}
              />
            ))}
          </View>
          {!place.length ? <AppText variant="caption" color="secondary">{t('fit.placeNone')}</AppText> : null}
          {place.includes('dumbbell') && unit ? (
            <View className="gap-1">
              <AppText variant="bodySemibold">{t('fit.heaviest', { unit: wUnit })}</AppText>
              <NumberField
                value={heaviest}
                onChange={(next) => setHeaviest(sanitizeNumericInput(next, 'decimal'))}
                accessibilityLabel={t('fit.heaviest', { unit: wUnit })}
                className="min-h-12 rounded-xl border border-surface-border bg-surface-raised px-4 text-tx-primary"
                style={{ fontSize: 17 }}
                placeholderColor={colors.txMuted}
              />
              <AppText variant="caption" color="secondary">{t('fit.heaviestHint')}</AppText>
            </View>
          ) : null}
        </View>
      ) : null}

      {!shown.length || (kind === 'days' && picked < 1) ? <AppText variant="body">{t('fit.nothingLeft')}</AppText>
        : shorter && !time ? <AppText variant="body">{t('fit.noShorter', { count: shorter.longest })}</AppText>
        : same ? <AppText variant="body">{t('fit.asPlanned')}</AppText> : (
        <>
          <View className="gap-1">
            <AppText variant="heading" headingLevel={2}>{t('fit.before')}</AppText>
            {done.length ? <AppText variant="body" color="secondary">{t('fit.doneAlready', { names: done.map(labelOf).join(', ') })}</AppText> : null}
            {planned.map((day) => (
              <AppText key={day.id} variant="body" color="secondary">{t('fit.planDay', { name: labelOf(day), what: sizeOf(day) })}</AppText>
            ))}
          </View>
          <View className="gap-3">
            <AppText variant="heading" headingLevel={2}>{t('fit.after')}</AppText>
            <AppText variant="body" color="secondary">{notes.join(' ')}</AppText>
            {startsLight(shown) ? <AppText variant="bodySemibold">{t('fit.why.startLight')}</AppText> : null}
            {shown.map((day, i) => <DayPreview key={`${day.id}-${i}`} day={day} plan={plan} unit={wUnit} shorter={wish.minutes != null || preview.wish.minutes != null} />)}
          </View>
        </>
      )}
      {saving === 'failed' ? <AppText variant="body" accessibilityRole="alert">{t('fit.notSaved')}</AppText> : null}
    </FormPage>
  )
}

