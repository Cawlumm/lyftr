import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { exerciseSteps, useTranslation, type Exercise } from '@lyftr/shared'
import { AppText } from '../ui'
import { ChevronDown, ChevronUp, Lightbulb } from '../ui/icons'
import { PRESS, TOUCH_MIN, interactive } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'

// The catalog's steps run to a dozen lines, which would push the sets off a phone. The preview is
// the first steps cut short, with the rest one tap away.
const PREVIEW_STEPS = 3
const PREVIEW_LINES = 2
// About what two lines hold on a phone: under it, nothing is cut.
const SHORT_STEP = 80

type Shown = 'none' | 'preview' | 'all'

// How to do an exercise, on its card in the running workout. Draws nothing when the exercise came
// without steps (its page says so). `initiallyOpen` starts it on the preview; opening it by hand
// shows everything, because that is what was asked for.
export function HowToCard({ exercise, initiallyOpen }: { exercise: Exercise; initiallyOpen: boolean }) {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  const [shown, setShown] = useState<Shown>(initiallyOpen ? 'preview' : 'none')
  const steps = exerciseSteps(exercise)
  if (steps.length === 0) return null
  const open = shown !== 'none'
  const fits = steps.length <= PREVIEW_STEPS && steps.every((s) => s.length <= SHORT_STEP)
  const cut = shown === 'preview' && !fits
  const toggle = () => setShown(open ? 'none' : 'all')
  const showAll = () => setShown('all')
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <View testID="how-to" className="overflow-hidden rounded-[14px] bg-surface-muted/60">
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={t('workouts.active.howToLabel', { name: exercise.name })}
        aria-expanded={open}
        style={{ minHeight: TOUCH_MIN }}
        className={`flex-row items-center justify-between gap-3 px-3.5 ${PRESS.row} ${interactive('hover:bg-surface-muted', { inset: true })}`}
      >
        <AppText variant="subheading" className="text-[15px]">{t('workouts.active.howTo')}</AppText>
        <Chevron size={18} color={colors.txMuted} />
      </Pressable>
      {open ? (
        <View className={`gap-2 px-3.5 ${cut ? 'pb-1' : 'pb-3.5'}`}>
          {(cut ? steps.slice(0, PREVIEW_STEPS) : steps).map((step, i) => (
            <View key={i} className="flex-row gap-2.5">
              {exercise.is_custom ? null : <AppText variant="bodySemibold" className="w-3 text-sm leading-5" style={{ color: accent }}>{i + 1}</AppText>}
              <AppText variant="body" className="flex-1 text-sm leading-5" numberOfLines={cut ? PREVIEW_LINES : undefined}>{step}</AppText>
            </View>
          ))}
          {cut ? (
            <Pressable
              onPress={showAll}
              accessibilityRole="button"
              accessibilityLabel={t('workouts.active.howToAllLabel', { name: exercise.name })}
              style={{ minHeight: TOUCH_MIN }}
              className={`justify-center self-start rounded-lg ${PRESS.control} ${interactive('hover:opacity-80')}`}
            >
              <AppText variant="bodySemibold" className="text-sm" style={{ color: accent }}>{t('workouts.active.howToAll')}</AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

// How to pick a weight, for a new lifter's exercise with no weight to go by.
export function WeightTip() {
  const { t } = useTranslation()
  const { accent } = useTheme()
  return (
    <View testID="weight-tip" className="w-full flex-row gap-3 rounded-[14px] bg-brand-500/15 px-3.5 py-3">
      <Lightbulb size={20} color={accent} />
      <AppText variant="body" className="flex-1 text-sm leading-5">
        <AppText variant="subheading" className="text-sm">{t('workouts.active.weightTip.title')}</AppText> {t('workouts.active.weightTip.body')}
      </AppText>
    </View>
  )
}
