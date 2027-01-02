import { useRef, useState } from 'react'
import { Animated, Image, PanResponder, Platform, Pressable, ScrollView, Text, View, useWindowDimensions, type ScrollViewInstance } from 'react-native'
import { router, type Href } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import { howToLines, howToSteps, isBodyOnly, muscleLabel, trackingTypeOf, useTranslation, type Exercise, type HowToStep, type Translate } from '@lyftr/shared'
import { AppText } from '../ui'
import { SHEET_SKY } from '../ui/sheetColors'
import { Camera, ChevronDown, ChevronUp, CloudOff, Info, Pencil } from '../ui/icons'
import { WEB_BUTTON, interactive } from '../ui/interaction'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { timedObject } from '../ui/objects'
import type { ObjectKey } from '../ui/objects'
import { PLATE } from '../ui/objects/hues'
import { useExercisePhoto } from '../../hooks/useExercisePhoto'
import { muscleChipLabel } from '../../utils/exerciseUtils'
import { useTheme } from '../../theme/useTheme'
import { BodyFigures, MovingFigure } from '../figures/ExerciseFigure'
import { useFigure, useFigureGround } from '../figures/useFigure'
import { cataloguePhoto } from './cataloguePhoto'
import { ExerciseMotion } from './ExerciseMotion'
import { writtenSteps } from './writtenSteps'

// Under this a phone gets the shorter picture.
const SHORT_HEIGHT = 760
// Under this our three lines are only all in sight beside a small one.
const TINY_HEIGHT = 640
// How far, or how fast, a pull on the picture has to go to put How to away.
const PULL_DISTANCE = 110
const PULL_FAST = 24
const PULL_VELOCITY = 0.5
// The long text's place among the steps that can be brought into sight.
const DETAIL = -1
// What scrolls fades out over this much at the foot, so a page with more on it shows that it has.
const FADE = 24

export const OBJECT_FOR: Partial<Record<string, ObjectKey>> = { barbell: 'barbell', kettlebells: 'kettlebell', dumbbell: 'dumbbell', cable: 'cable', machine: 'bench', 'e-z-curl-bar': 'ez-bar', bands: 'bands', 'body-only': 'bodyweight', 'medicine-ball': 'medicine-ball', 'exercise-ball': 'exercise-ball', 'foam-roll': 'gym-bag', other: 'gym-bag' }

/** The thing an exercise stands as: what a timed one is, else its gear. */
export const exerciseObject = (exercise: { equipment: string; tracking_type?: string }): ObjectKey =>
  timedObject(trackingTypeOf(exercise), isBodyOnly(exercise.equipment)) ?? OBJECT_FOR[exercise.equipment] ?? 'kettlebell'

// The body, small: which muscle, said in words beside it.
function Muscles({ exercise, words }: { exercise: Exercise; /** The big picture is the body already. */ words?: boolean }) {
  const { t } = useTranslation()
  const also = (exercise.secondary_muscles ?? []).filter((m) => m !== exercise.muscle_group)
  if (!exercise.muscle_group) return null
  const name = muscleChipLabel(exercise.muscle_group)
  const rest = also.slice(0, 3).map((m) => muscleLabel(m).toLocaleLowerCase()).join(', ')
  return (
    <View testID="how-to-muscles" accessible accessibilityLabel={rest ? t('workouts.howTo.musclesAlso', { main: name, also: rest }) : name} className="min-h-[58px] flex-row items-center gap-3">
      {words ? null : (
        <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><BodyFigures exercise={exercise} height={72} /></View>
      )}
      <View className="flex-1">
        <AppText variant="bodySemibold">{name}</AppText>
        {rest ? <AppText variant="caption" color="secondary">{t('workouts.howTo.also', { list: rest })}</AppText> : null}
      </View>
    </View>
  )
}

export function StepRow({ step, number, open, onToggle, onPlace }: {
  step: HowToStep
  /** Absent for a custom exercise's own lines. */
  number?: number
  open: boolean
  onToggle?: () => void
  onPlace: (y: number, height: number) => void
}) {
  const { isDark, colors, accent } = useTheme()
  const ink = PLATE[isDark ? 'dark' : 'light']
  const foldable = !!onToggle && step.more.length > 0
  const Chevron = open ? ChevronUp : ChevronDown
  const tip = open ? undefined : step.tip
  const body = (
    <>
      {number != null ? <Text maxFontSizeMultiplier={1.8} className="w-[30px] font-display text-[21px] leading-[24px]" style={{ color: accent }}>{number}</Text> : null}
      <View className="flex-1">
        <Text className="font-sans-semibold text-[17.5px] leading-6 text-tx-primary">{step.first}</Text>
        {tip ? (
          <View className="mt-1 flex-row gap-1.5">
            <View className="pt-0.5"><Info size={16} color={accent} /></View>
            <Text testID="how-to-tip" className="flex-1 font-sans-semibold text-[15.5px] leading-[21px]" style={{ color: accent }}>{tip}</Text>
          </View>
        ) : null}
        {open ? step.more.map((m) => <Text key={m} className="mt-1.5 font-sans text-[16.5px] leading-[22px]" style={{ color: ink.quiet }}>{m}</Text>) : null}
      </View>
      <View className="w-[22px] items-end pt-1">{foldable ? <Chevron size={18} color={colors.txMuted} /> : null}</View>
    </>
  )
  const props = {
    onLayout: (e: { nativeEvent: { layout: { y: number; height: number } } }) => onPlace(e.nativeEvent.layout.y, e.nativeEvent.layout.height),
    className: `min-h-[46px] flex-row items-start py-[11px] ${number === 1 || number == null ? '' : 'border-t'}`,
    style: { borderColor: ink.line },
  }
  return foldable ? (
    <Pressable {...props} testID="how-to-step" onPress={onToggle} accessibilityRole={WEB_BUTTON} accessibilityState={{ expanded: open }} aria-expanded={open}>{body}</Pressable>
  ) : (
    <View {...props} testID="how-to-step" accessible>{body}</View>
  )
}

/** The steps every place shows for an exercise: the catalogue's, and our own three lines where it has
 *  none, or in their place when `short` asks. */
export function shownSteps(t: Translate, exercise: Exercise, short?: boolean): HowToStep[] {
  const written = howToSteps(writtenSteps(exercise), exercise.is_custom)
  const lines = short || written.length === 0 ? howToLines(t, exercise) : []
  return lines.length > 0 ? lines.map((first) => ({ first, more: [] })) : written
}

/**
 * How to do one exercise: the movement, our three lines where we wrote them (else the catalogue's
 * steps), the muscles. One piece in two sizes. `workout`
 * fills the box it is given and scrolls its own steps, folded to a sentence each, muscles last: the
 * workout and the pickers' sheet. `page` is for the top of a page that scrolls itself: steps unfolded,
 * muscles first.
 */
export function HowTo({ exercise, size = 'workout', onClose, editable, framed }: {
  exercise: Exercise
  size?: 'workout' | 'page'
  /** Pulling the picture down calls this. */
  onClose?: () => void
  /** An own exercise with nothing to show gets a way to add it. */
  editable?: boolean
  /** In a sheet: the picture is a rounded card with its own edges. */
  framed?: boolean
}) {
  const { t } = useTranslation()
  const { isDark, colors, accent } = useTheme()
  const ground = framed ? SHEET_SKY[isDark ? 'dark' : 'light'][2] : colors.base
  const { height } = useWindowDimensions()
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set())
  const [failed, setFailed] = useState(false)
  const { figure, onFigureError, figureWaits, body } = useFigure(exercise)
  const own = useExercisePhoto(exercise.id, 'full', exercise.photo_id)
  const catalogue = cataloguePhoto(exercise.image_url)
  const uri = exercise.photo_id ? own.uri : catalogue
  const noPicture = !figure && !figureWaits && !body && (failed || own.failed || !(exercise.photo_id || catalogue))
  const steps = shownSteps(t, exercise, true)
  const lines = howToLines(t, exercise).length > 0
  const written = lines ? howToSteps(writtenSteps(exercise), false) : []
  const [detail, setDetail] = useState(false)
  const page = size === 'page'
  const figureGround = useFigureGround()
  const More = detail ? ChevronUp : ChevronDown

  const scroll = useRef<ScrollViewInstance>(null)
  const view = useRef({ y: 0, height: 0 })
  // The step just unfolded, to be brought into sight once it has its new height.
  const reveal = useRef<number | null>(null)
  const place = (i: number) => (y: number, h: number) => {
    if (reveal.current !== i || !view.current.height) return
    reveal.current = null
    const over = y + h - view.current.y - view.current.height
    if (over > 0) scroll.current?.scrollTo({ y: Math.min(y, view.current.y + over), animated: true })
  }
  const toggle = (i: number) => {
    const next = new Set(open)
    if (!next.delete(i)) { next.add(i); reveal.current = i }
    setOpen(next)
  }

  const pull = useRef(new Animated.Value(0)).current
  const close = useRef(onClose)
  close.current = onClose
  const [pan] = useState(() => {
    const native = Platform.OS !== 'web'
    const back = () => Animated.spring(pull, { toValue: 0, bounciness: 0, useNativeDriver: native }).start()
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => !!close.current && g.dy > 12 && g.dy > Math.abs(g.dx),
      onPanResponderMove: (_, g) => pull.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > PULL_DISTANCE || (g.dy > PULL_FAST && g.vy > PULL_VELOCITY)) close.current?.()
        else back()
      },
      onPanResponderTerminate: back,
    })
  })

  const short = height < SHORT_HEIGHT
  const tiny = lines && height < TINY_HEIGHT
  const big = tiny ? 130 : short ? 176 : 260
  const object = OBJECT_IMAGES[exerciseObject(exercise)]
  const picture = (
    <View {...pan.panHandlers} testID="how-to-picture" className={framed ? 'mx-5 mb-1 overflow-hidden rounded-3xl' : undefined}>
      {figure || figureWaits || body ? (
        <View className="justify-center" style={{ height: big, backgroundColor: framed ? figureGround : undefined }}>
          {figure ? <MovingFigure name={figure} button onError={onFigureError} />
            : body ? <BodyFigures exercise={exercise} height={big - 16} /> : null}
        </View>
      ) : noPicture ? (
        <View className="items-center justify-center" style={{ height: tiny ? 96 : short ? 116 : 176 }}>
          {object ? <Image source={object} resizeMode="contain" style={{ width: tiny ? 96 : short ? 116 : 176, height: tiny ? 96 : short ? 116 : 176 }} /> : null}
        </View>
      ) : uri ? (
        <ExerciseMotion sky own={!!exercise.photo_id} framed={framed} source={{ uri }} endUrl={exercise.photo_id ? undefined : cataloguePhoto(exercise.image_url_end)} onError={() => setFailed(true)} className={`w-full ${tiny ? 'h-[104px]' : short ? 'h-[150px]' : 'h-[236px]'}`} />
      ) : <View style={{ height: tiny ? 104 : short ? 150 : 236 }} />}
    </View>
  )

  const link = (label: string, Icon: typeof Camera) => (
    <Pressable
      onPress={() => router.push(`/workouts/exercise/${exercise.id}` as unknown as Href)}
      accessibilityRole={WEB_BUTTON}
      className={`min-h-11 flex-row items-center gap-2 active:opacity-60 ${interactive('hover:opacity-80')}`}
    >
      <Icon size={18} color={accent} />
      <Text className="font-sans-semibold text-base" style={{ color: accent }}>{label}</Text>
    </Pressable>
  )

  const words = (
    <>
      {/* An own photo that did not come. A catalogue picture may be gone for good: the object stands there. */}
      {own.failed || (failed && exercise.photo_id) ? (
        <View testID="how-to-no-signal" className="mb-1 flex-row items-start gap-2.5 rounded-2xl bg-surface-muted px-3.5 py-3">
          <CloudOff size={19} color={accent} />
          <AppText variant="bodySemibold" className="flex-1">{t(steps.length ? 'workouts.howTo.noSignal' : 'workouts.howTo.noSignalOnly')}</AppText>
        </View>
      ) : null}
      {page ? <Muscles exercise={exercise} words={body} /> : null}
      {steps.map((step, i) => (
        <StepRow
          key={`${i}:${step.first}`}
          step={step}
          number={exercise.is_custom ? undefined : i + 1}
          open={page || open.has(i)}
          onToggle={page ? undefined : () => toggle(i)}
          onPlace={place(i)}
        />
      ))}
      {written.length > 0 ? (
        <Pressable
          testID="how-to-more"
          onPress={() => { if (!detail) reveal.current = DETAIL; setDetail(!detail) }}
          accessibilityRole={WEB_BUTTON}
          accessibilityState={{ expanded: detail }}
          aria-expanded={detail}
          className={`min-h-11 flex-row items-center gap-1.5 self-start pr-3 active:opacity-60 ${interactive('hover:opacity-80')}`}
        >
          <Text className="font-sans-semibold text-base" style={{ color: accent }}>{t('workouts.howTo.more')}</Text>
          <More size={18} color={accent} />
        </Pressable>
      ) : null}
      {detail && written.length > 0 ? (
        <View testID="how-to-detail" onLayout={(e) => place(DETAIL)(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}>
          {written.map((step, i) => <StepRow key={`${i}:${step.first}`} step={step} number={i + 1} open onPlace={() => {}} />)}
        </View>
      ) : null}
      {steps.length === 0 && (exercise.is_custom || Platform.OS === 'web') ? (
        <View className="py-2">
          <AppText variant="bodySemibold">{t(exercise.is_custom ? 'workouts.howTo.nothingWritten' : 'exercises.detail.noInstructions')}</AppText>
          {exercise.is_custom && editable ? (
            <View className="flex-row flex-wrap gap-x-6">
              {exercise.photo_id ? null : link(t('workouts.howTo.addPhoto'), Camera)}
              {link(t('workouts.howTo.writeStep'), Pencil)}
            </View>
          ) : null}
        </View>
      ) : null}
      {page ? null : <View className="pt-2"><Muscles exercise={exercise} words={body} /></View>}
    </>
  )

  if (page) return <View testID="how-to-page">{picture}<View className="px-5 pt-1">{words}</View></View>
  return (
    // A style, not a class: NativeWind does not reach React Native's Animated.View, and without a bounded
    // box the steps cannot scroll.
    <Animated.View testID="how-to-view" style={{ flex: 1, minHeight: 0, transform: [{ translateY: pull }] }}>
      {picture}
      <ScrollView
        ref={scroll}
        testID="how-to-steps"
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: FADE }}
        scrollEventThrottle={32}
        onScroll={(e) => { view.current.y = e.nativeEvent.contentOffset.y }}
        onLayout={(e) => { view.current.height = e.nativeEvent.layout.height }}
      >
        {words}
      </ScrollView>
      <LinearGradient pointerEvents="none" colors={[`${ground}00`, ground]} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: FADE }} />
    </Animated.View>
  )
}
