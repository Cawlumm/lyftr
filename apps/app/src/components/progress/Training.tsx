import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Image, Platform, Pressable, RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import {
  displayVolume, formatDay, formatNumber, looksBack, movedIn, muscleChipLabel, newBests, RANGES,
  rackLifts, trainingSummary, uiMessage, useTranslation, weightShort, workoutDay,
  type Look, type Range,
} from '@lyftr/shared'
import { AppText, Button, EmptyState, ErrorState, IconButton, interactive, linkProps, ListRow, Screen, SegmentedControl, Skeleton, SR_ONLY, Toast } from '../ui'
import { ChevronRight, Dumbbell, Share } from '../ui/icons'
import { edgeBleed } from '../ui/ContentColumn'
import { ProgressHeader } from '../shell/TabHeader'
import { useTabBarInset } from '../shell/barLayout'
import { ShareImageSheet } from '../share/ShareImageSheet'
import { BodyHeatMap } from '../workouts/BodyHeatMap'
import { useSettingsStore } from '../../lib/lyftr'
import { haptic } from '../../lib/haptics'
import { useBreakpoint } from '../../lib/useBreakpoint'
import { useDisplayUnit } from '../../lib/useUnitKnown'
import { useTheme } from '../../theme/useTheme'
import { ART } from './liftArt'
import { LiftRack, type RackRow } from './LiftRack'
import { rackRows } from './rows'
import { BarsCard, barsCardHeight, CARD_W } from './ShareCards'
import { useTrainingData } from './useTrainingData'
import { sentence, setSpoken, setValue } from './words'

const open = (href: string) => { haptic.select(); router.navigate(href as never) }
const liftHref = (row: RackRow) => `/workouts/exercise/${row.key}`
const PNG_W = 1080
// What a screen reader is told without moving to it (web; native announces).
const LIVE = Platform.OS === 'web' ? { 'aria-live': 'polite' as const } : {}

// Progress, the Training part: the person's own bars then and now, and under them everything they
// have lifted. One control rules the rack, the total and the sentence.
export function Training() {
  const { t } = useTranslation()
  const { accent, isDark, colors } = useTheme()
  const barInset = useTabBarInset()
  const { lg } = useBreakpoint()
  const wide = Platform.OS === 'web' && lg
  const window = useWindowDimensions()
  const settings = useSettingsStore((s) => s.settings)
  const unit = useDisplayUnit()
  const { workouts, bests: lifted, today, error, refreshing, onRefresh, retry } = useTrainingData()

  const [look, setLook] = useState<Look>('now')
  const [lastBack, setLastBack] = useState<Range>('t')
  // Which picture was last asked for, and whether its sheet is up. The sheet stays mounted when it
  // closes: an iPhone shares only once it has gone, and one taken out of the page never says so.
  const [sharing, setSharing] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [shareFailed, setShareFailed] = useState('')
  const [said, setSaid] = useState('')

  // The looks back that have something to show: a control for a time with nothing in it says nothing.
  const available = useMemo(() => RANGES.filter((r) => looksBack(rackLifts(lifted, r)).includes(r)), [lifted])
  const range: Range = available.length && !available.includes(lastBack) ? (available.includes('t') ? 't' : available[0]) : lastBack
  const shown: Look = look !== 'now' && !available.includes(look) ? 'now' : look
  const lifts = useMemo(() => rackLifts(lifted, range), [lifted, range])
  const moved = useMemo(() => movedIn(workouts ?? [], today, range), [workouts, today, range])
  const summary = useMemo(() => trainingSummary(workouts ?? [], today, range), [workouts, today, range])
  const bests = useMemo(() => newBests(workouts ?? []).slice(0, 3), [workouts])
  const rows = useMemo(() => (unit ? rackRows(lifts, shown, range, unit, settings, t, today) : []), [lifts, shown, range, unit, settings, t, today])
  const history = useMemo(() => {
    const days = (workouts ?? []).map(workoutDay).sort()
    return days.length ? { first: days[0], last: days[days.length - 1] } : undefined
  }, [workouts])
  const say = sentence(lifts, shown, range, available.length > 0, today, t, history)

  // A screen reader hears what changed: the sentence and the numbers now hanging there.
  const changed = useRef<Look | null>(null)
  useEffect(() => {
    if (changed.current === null) { changed.current = shown; return }
    if (changed.current === shown) return
    changed.current = shown
    const words = [say.title, say.sub, ...rows.map((r) => r.label)].filter(Boolean).join('. ')
    if (Platform.OS === 'web') setSaid(words)
    else AccessibilityInfo.announceForAccessibility(words)
  }, [shown, say.title, say.sub, rows])

  const shareBars = () => { setSharing(true); setShareOpen(true) }
  const looks: Look[] = [...RANGES.filter((r) => available.includes(r)), 'now']

  const header = (
    <ProgressHeader
      part="training"
      action={rows.length ? <IconButton icon={Share} label={t('training.share.bars')} onPress={shareBars} variant="ghost" size="md" /> : undefined}
    />
  )
  const frame = (body: ReactNode) => (
    <Screen maxWidth={wide ? 'wide' : undefined} tallSky>
      <ScrollView
        style={edgeBleed.style}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: edgeBleed.pad, paddingBottom: 32 + barInset }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={accent} colors={[accent]} />}
      >
        <View className="py-4">{body}</View>
      </ScrollView>
    </Screen>
  )

  if (error) {
    return frame(
      <>
        {header}
        <ErrorState size="page" title={t('workouts.list.loadFailed')} message={uiMessage(error)} onRetry={retry} />
      </>,
    )
  }
  if (!workouts || !unit) {
    // The page's own shapes, so nothing moves when it arrives.
    return frame(
      <View className="gap-4">
        {header}
        <Skeleton height={56} radius={16} />
        <Skeleton height={44} radius={22} />
        <Skeleton height={430} radius={20} />
      </View>,
    )
  }
  if (!workouts.length) {
    return frame(
      <>
        {header}
        <EmptyState icon={Dumbbell} title={t('training.empty.title')} subtitle={t('training.empty.sub')} action={<Button title={t('training.empty.go')} onPress={() => open('/workouts/start')} />} />
      </>,
    )
  }

  const unitWord = weightShort(unit)
  const amount = (lbs: number) => formatNumber(displayVolume(lbs, unit), { decimals: 0, grouped: true })
  const counted = t('training.count.workouts', { count: moved.workouts })
  // "Your first" only when it holds every workout there is.
  const span = available.length || workouts.length > moved.workouts ? t(`training.span.${range}`) : t('training.span.first', { count: moved.workouts })
  const spanned = available.length || workouts.length > moved.workouts ? `${span}, ${counted}` : span
  const lead = (
    <View>
      <View {...LIVE} style={SR_ONLY}><Text>{said}</Text></View>
      <AppText variant="heading" className="mt-3 text-[27px] leading-[33px]">{say.title}</AppText>
      {say.sub ? <AppText variant="body" color="secondary">{say.sub}</AppText> : null}
      {available.length ? (
        <SegmentedControl
          className="mt-3"
          // With more than one look back there is no room for "ago" on each.
          options={looks.map((v) => ({ value: v, label: t(v !== 'now' && looks.length === 2 ? `training.lookAgo.${v}` : `training.look.${v}`) }))}
          value={shown}
          onChange={(v) => { setLook(v); if (v !== 'now') setLastBack(v) }}
        />
      ) : null}
      {rows.length ? (
        <View className="mt-3">
          <LiftRack rows={rows} label={t('training.lifts.title')} short={!wide && window.height < 700} hrefOf={liftHref} />
        </View>
      ) : null}
    </View>
  )

  // Nothing in this time: nothing to add up.
  const total = moved.lbs > 0 ? (
    <AppText variant="bodySemibold" className="mt-4" style={{ fontVariant: ['tabular-nums'] }}>
      {t('training.total', { weight: amount(moved.lbs), unit: unitWord, span: spanned })}
    </AppText>
  ) : null

  const newOnes = bests.length ? (
    <View className="mt-6 gap-2">
      <AppText variant="heading">{t('training.bests.title')}</AppText>
      <View className="flex-row gap-2">
        {bests.map((b) => {
          const body = b.set.weight === 0
          return (
            <Pressable
              key={`${b.exerciseId}:${b.workoutId}`}
              {...linkProps(`/workouts/${b.workoutId}`, () => open(`/workouts/${b.workoutId}`))}
              accessibilityLabel={t('training.bests.label', { name: b.name, set: setSpoken(b.set, unit, t), day: formatDay(b.day, 'monthDayLong') })}
              className={`min-w-0 flex-1 items-center rounded-2xl active:opacity-70 ${interactive('hover:opacity-85')}`}
            >
              <View style={{ width: 104, height: 104 }}>
                <Image source={ART.discBest} style={{ width: 104, height: 104 }} />
                <View className="absolute left-0 right-0 items-center" style={{ top: 68 }}>
                  {/* On the cream plate in both themes, so its own ink. */}
                  <Text maxFontSizeMultiplier={1.1} className="font-display text-[14px] text-slate-900">{setValue(b.set, body, unit, t)}</Text>
                </View>
              </View>
              <AppText variant="label" numberOfLines={2} className="mt-1 text-center">{b.name}</AppText>
            </Pressable>
          )
        })}
      </View>
    </View>
  ) : null

  const most = summary.muscles[0]
  const fewest = summary.muscles[summary.muscles.length - 1]
  const least = most && fewest.sets < most.sets ? fewest : undefined
  const sets = (n: number) => t('common.count.sets', { count: n })
  const worked = most ? (
    <View className="mt-6 gap-2">
      <AppText variant="heading">{t('training.muscles.title')}</AppText>
      <BodyHeatMap muscles={summary.muscles} />
      <AppText variant="caption" className="text-center">
        {[
          t('training.muscles.most', { muscle: muscleChipLabel(most.muscle), sets: sets(most.sets) }),
          least ? t('training.muscles.least', { muscle: muscleChipLabel(least.muscle), sets: sets(least.sets) }) : '',
        ].filter(Boolean).join(' ')}
      </AppText>
    </View>
  ) : null

  const link = (title: string, sub: string, href: string) => (
    <ListRow primary={title} secondary={sub} onPress={() => open(href)} right={<ChevronRight size={20} color={colors.txSecondary} />} />
  )
  const ways = (
    <View className="mt-4">
      {summary.perWeek > 0 ? link(t('training.week.title', { count: Math.round(summary.perWeek * 10) / 10, n: formatNumber(summary.perWeek, { decimals: 1 }) }), t('training.week.sub'), '/workouts') : null}
      {link(t('training.all.title'), t('training.all.sub', { count: lifted.length || summary.exercises }), '/workouts/exercises')}
    </View>
  )

  // The picture to send.
  const barsTitle = t('training.share.barsTitle', { month: formatDay(today, 'monthYearLong') })
  // The plates stay: they are the picture. Only what is written goes.
  const barsRows = sharing ? rows.map((r) => (hidden ? { ...r, value: '', note: undefined } : r)) : []
  const cardH = sharing ? barsCardHeight(barsRows) : 0
  const previewH = Math.min(360, window.height * 0.45)

  return (
    <>
      {frame(
        <>
          {header}
          {wide ? (
            <View className="flex-row items-start gap-14">
              <View className="min-w-0 flex-1">{lead}{total}{newOnes}</View>
              <View className="min-w-0 flex-1">{worked}{ways}</View>
            </View>
          ) : (
            <>
              {lead}
              {total}
              {newOnes}
              {worked}
              {ways}
            </>
          )}
        </>,
      )}
      {sharing && cardH ? (
        <ShareImageSheet
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          onShareFailed={setShareFailed}
          preview={{ width: (previewH * CARD_W) / cardH, height: previewH }}
          info={{ kind: 'bars', width: PNG_W, height: Math.round((PNG_W * cardH) / CARD_W) }}
          version={[hidden, shown, range, isDark, unit].join()}
          words={{
            title: t('training.share.sheet'),
            alt: [barsTitle, ...barsRows.map((r) => [r.name, r.value, r.note?.trim()].filter(Boolean).join(' '))].join(', '),
            save: t('yearReview.sheet.save'),
            share: t('training.share.send'),
            failed: t('yearReview.sheet.failed'),
          }}
          option={{ label: t('training.share.hide'), value: hidden, onChange: setHidden }}
        >
          <BarsCard title={barsTitle} rows={barsRows} />
        </ShareImageSheet>
      ) : null}
      {shareFailed ? <Toast variant="error" title={shareFailed} onDismiss={() => setShareFailed('')} /> : null}
    </>
  )
}
