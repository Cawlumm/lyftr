import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { AccessibilityInfo, Image, Platform, Pressable, RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { router, useFocusEffect } from 'expo-router'
import {
  addDays, displayVolume, formatDay, formatNumber, isFigure, looksBack, muscleChipLabel, newBests, RANGES,
  rackLifts, todayStr, towerOf, trainingSummary, uiMessage, useTranslation, volumeComparison, weightShort, workoutDay,
  type Look, type Range, type TowerPlate,
} from '@lyftr/shared'
import { AppText, Button, EmptyState, ErrorState, IconButton, interactive, linkProps, ListRow, Screen, SegmentedControl, Skeleton, SR_ONLY, Toast } from '../ui'
import { ChevronRight, Dumbbell, Share } from '../ui/icons'
import { edgeBleed, GUTTER } from '../ui/ContentColumn'
import { SKY } from '../ui/objects/hues'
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
import { towerLayout } from './liftLayout'
import { LiftRack, type RackRow } from './LiftRack'
import { rackRows } from './rows'
import { BarsCard, barsCardHeight, CARD_W, TowerCard, towerCardHeight } from './ShareCards'
import { Tower, type TowerWords } from './Tower'
import { useTrainingData } from './useTrainingData'
import { sentence, setSpoken, setValue } from './words'

const open = (href: string) => { haptic.select(); router.navigate(href as never) }
const liftHref = (row: RackRow) => `/workouts/exercise/${row.key}`
const PNG_W = 1080
// A long total shrinks to its line on a phone; react-native-web cannot, so it may wrap there.
const ONE_LINE = Platform.OS === 'web' ? {} : { adjustsFontSizeToFit: true, numberOfLines: 1 }
// What a screen reader is told without moving to it (web; native announces).
const LIVE = Platform.OS === 'web' ? { 'aria-live': 'polite' as const } : {}

// Progress, the Training part: the person's own bars then and now, and under them everything they
// have lifted, stacked. One control rules the rack, the tower and the sentence.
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
  const [picked, setPicked] = useState(0)
  const [fall, setFall] = useState(false)
  const [towerWidth, setTowerWidth] = useState(0)
  // Which picture was last asked for, and whether its sheet is up. The sheet stays mounted when it
  // closes: an iPhone shares only once it has gone, and one taken out of the page never says so.
  const [sharing, setSharing] = useState<'bars' | 'tower' | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [shareFailed, setShareFailed] = useState('')
  const [said, setSaid] = useState('')
  const towerRef = useRef<ComponentRef<typeof View>>(null)

  // The looks back that have something to show: a control for a time with nothing in it says nothing.
  const available = useMemo(() => RANGES.filter((r) => looksBack(rackLifts(lifted, r)).includes(r)), [lifted])
  const range: Range = available.length && !available.includes(lastBack) ? (available.includes('t') ? 't' : available[0]) : lastBack
  const shown: Look = look !== 'now' && !available.includes(look) ? 'now' : look
  const lifts = useMemo(() => rackLifts(lifted, range), [lifted, range])
  const tower = useMemo(() => towerOf(workouts ?? [], today, range), [workouts, today, range])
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

  // The tower's top plates come down once a visit, when it comes into sight.
  const see = useCallback(() => {
    towerRef.current?.measureInWindow((_x, y, _w, h) => { if (h > 0 && y < window.height * 0.6) setFall(true) })
  }, [window.height])
  useFocusEffect(useCallback(() => () => setFall(false), []))

  const shareBars = () => { setSharing('bars'); setShareOpen(true) }
  const shareTower = () => { setSharing('tower'); setShareOpen(true) }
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
        scrollEventThrottle={64}
        onScroll={see}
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
        <ErrorState title={t('workouts.list.loadFailed')} message={uiMessage(error)} onRetry={retry} />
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
  const counted = t('training.count.workouts', { count: tower.workouts })
  // "Your first" only when it holds every workout there is.
  const span = available.length || workouts.length > tower.workouts ? t(`training.span.${range}`) : t('training.span.first', { count: tower.workouts })
  const spanned = available.length || workouts.length > tower.workouts ? `${span}, ${counted}` : span
  const like = volumeComparison(tower.lbs)
  const pitched = available.length ? range : 'm'
  const at = Math.min(picked, Math.max(0, tower.plates.length - 1))
  const dayWords = (day: string) => (day === todayStr() ? t('common.day.today') : formatDay(day, 'monthDayLong'))
  const plateWords = (p: TowerPlate): TowerWords => {
    const title = range === 'y'
      ? (p.day >= addDays(today, -6) ? t('training.tower.thisWeek') : t('training.ago.weekOf', { day: formatDay(p.day, 'monthDayLong') }))
      : p.name
    const lines = [range === 'y' ? t('training.count.workouts', { count: p.workouts }) : dayWords(p.day), `${amount(p.lbs)} ${unitWord}`]
    return { title, lines, label: [title, ...lines].join(', ') }
  }
  const plate = tower.plates[at]
  const layoutFor = (width: number) => towerLayout(tower.plates, tower.before, width, pitched, isDark)

  const [sky1, sky2] = SKY[isDark ? 'dark' : 'light']
  const lead = (
    <View>
      <View {...LIVE} style={SR_ONLY}><Text>{said}</Text></View>
      <AppText variant="heading" className="mt-3 text-[27px] leading-[33px]">{say.title}</AppText>
      {say.sub ? <AppText variant="body" color="secondary">{say.sub}</AppText> : null}
      {available.length ? (
        <SegmentedControl
          className="mt-3"
          options={looks.map((v) => ({ value: v, label: t(`training.look.${v}`) }))}
          value={shown}
          onChange={(v) => { setLook(v); if (v !== 'now') { setLastBack(v); setPicked(0) } }}
        />
      ) : null}
      {rows.length ? (
        <View className="mt-3">
          <LiftRack rows={rows} label={t('training.lifts.title')} short={!wide && window.height < 700} hrefOf={liftHref} />
        </View>
      ) : null}
    </View>
  )

  // Nothing in this time: no tower, and no sky of its own to end on an edge.
  const stacked = !tower.workouts ? null : (
    <View ref={towerRef} onLayout={see} collapsable={false}>
      <LinearGradient
        // Clear in the sky's own colour: iOS runs 'transparent', which is clear black, through grey.
        colors={wide ? ['transparent', 'transparent'] : [`${sky2}00`, sky2, sky2, sky1]}
        locations={wide ? undefined : [0, 0.26, 0.55, 1]}
        style={wide ? undefined : { marginHorizontal: -GUTTER, paddingHorizontal: GUTTER }}
      >
        <View className="flex-row items-start pt-5">
          <View className="min-w-0 flex-1">
            <AppText variant="bodySemibold" color="secondary">{t('training.tower.title')}</AppText>
            {tower.lbs > 0 ? (
              <View accessible accessibilityLabel={t('training.tower.total', { weight: amount(tower.lbs), unit: unitWord, span: spanned })}>
                <AppText variant="numeric" maxFontSizeMultiplier={1.4} className="text-[54px] leading-[60px]" {...ONE_LINE}>{amount(tower.lbs)}</AppText>
                <AppText variant="bodySemibold" color="secondary">{`${unitWord}, ${spanned}`}</AppText>
              </View>
            ) : (
              <AppText variant="heading">{spanned}</AppText>
            )}
          </View>
          {tower.plates.length ? <IconButton icon={Share} label={t('training.share.tower')} onPress={shareTower} variant="ghost" size="md" /> : null}
        </View>
        {tower.plates.length ? (
          <View testID="tower-scroll" className="mt-1" style={{ marginHorizontal: -GUTTER }} onLayout={(e) => setTowerWidth(e.nativeEvent.layout.width)}>
            {towerWidth ? (
              <Tower
                layout={layoutFor(towerWidth)}
                width={towerWidth}
                picked={at}
                onPick={(i) => { haptic.select(); setPicked(i) }}
                onOpen={plate.workoutId === undefined ? undefined : () => open(`/workouts/${plate.workoutId}`)}
                words={plateWords(plate)}
                // A felt figure on the rack is his colour: they do not share the page.
                buddy={!lifts.some((l) => isFigure(l.picture))}
                fall={fall}
                beforeWords={tower.before.length ? t('training.tower.before', { span: t(`training.before.${range}`) }) : undefined}
              />
            ) : null}
          </View>
) : null}
      </LinearGradient>
      {like ? <AppText variant="subheading" className="mt-3 text-[17px]">{t('training.tower.like', { object: t(`yearReview.total.compare.${like.key}`, { count: like.count }) })}</AppText> : null}
      {tower.plates.length ? (
        <AppText variant="caption">{range === 'y' && available.length ? t('training.tower.eachWeek', { count: tower.plates.length }) : t('training.tower.eachWorkout')}</AppText>
      ) : null}
    </View>
  )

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
      {summary.perWeek > 0 ? link(t('training.week.title', { n: formatNumber(summary.perWeek, { decimals: 1 }) }), t('training.week.sub'), '/workouts') : null}
      {link(t('training.all.title'), t('training.all.sub', { count: lifted.length || summary.exercises }), '/workouts/exercises')}
    </View>
  )

  // The two pictures to send.
  const towerTitle = tower.lbs > 0 && !hidden
    ? t('training.share.towerTitle', { weight: `${amount(tower.lbs)} ${unitWord}`, span })
    : t('training.share.towerHidden', { workouts: counted, span })
  const barsTitle = t('training.share.barsTitle', { month: formatDay(today, 'monthYearLong') })
  // The plates stay: they are the picture. Only what is written goes.
  const barsRows = sharing === 'bars' ? rows.map((r) => (hidden ? { ...r, value: '', note: undefined } : r)) : []
  const towerCard = sharing === 'tower' ? layoutFor(CARD_W) : null
  const cardH = sharing === 'bars' ? barsCardHeight(barsRows) : towerCard ? towerCardHeight(towerCard) : 0
  const previewH = Math.min(360, window.height * 0.45)

  return (
    <>
      {frame(
        <>
          {header}
          {wide ? (
            <View className="flex-row items-start gap-14">
              <View className="min-w-0 flex-1">{lead}{newOnes}</View>
              <View className="min-w-0 flex-1">{stacked}{worked}{ways}</View>
            </View>
          ) : (
            <>
              {lead}
              <View className="mt-4">{stacked}</View>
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
          info={{ kind: sharing, width: PNG_W, height: Math.round((PNG_W * cardH) / CARD_W) }}
          version={[sharing, hidden, shown, range, isDark, unit].join()}
          words={{
            title: t('training.share.sheet'),
            alt: sharing === 'bars' ? [barsTitle, ...barsRows.map((r) => [r.name, r.value, r.note?.trim()].filter(Boolean).join(' '))].join(', ') : towerTitle,
            save: t('yearReview.sheet.save'),
            share: t('training.share.send'),
            failed: t('yearReview.sheet.failed'),
          }}
          option={{ label: t('training.share.hide'), value: hidden, onChange: setHidden }}
        >
          {towerCard ? <TowerCard title={towerTitle} layout={towerCard} /> : <BarsCard title={barsTitle} rows={barsRows} />}
        </ShareImageSheet>
      ) : null}
      {shareFailed ? <Toast variant="error" title={shareFailed} onDismiss={() => setShareFailed('')} /> : null}
    </>
  )
}
