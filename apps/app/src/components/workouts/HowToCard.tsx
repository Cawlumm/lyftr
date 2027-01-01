import { useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { howToLines, previewStep, useTranslation, type Exercise } from '@lyftr/shared'
import { AppText } from '../ui'
import { ChevronDown, ChevronUp, Lightbulb } from '../ui/icons'
import { PRESS, TOUCH_MIN, interactive } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'
import { writtenSteps } from './writtenSteps'

type Shown = 'none' | 'first' | 'all'

// How to do an exercise, on its card in the running workout. Draws nothing when the exercise came
// without steps (its page says so). `initiallyOpen` starts it on a preview, the start of the first
// step in whole sentences, because the catalog's steps can fill a phone and the sets come first. Once
// a set is done it has been read, and it folds out of their way. What a person opens or closes
// themselves stays as they left it, and opening it shows everything.
export function HowToCard({ exercise, initiallyOpen, started }: { exercise: Exercise; initiallyOpen: boolean; started: boolean }) {
  const { t } = useTranslation()
  const { colors, accent } = useTheme()
  const [chosen, setChosen] = useState<Shown | null>(null)
  // Un-ticking the set does not bring it back.
  const wasStarted = useRef(started)
  wasStarted.current ||= started
  const shown: Shown = chosen ?? (initiallyOpen && !wasStarted.current ? 'first' : 'none')
  // Our own three lines fit as they are; the catalogue's steps are for a lift we have not written about.
  const lines = howToLines(t, exercise)
  const steps = lines.length > 0 ? lines : writtenSteps(exercise)
  if (steps.length === 0) return null
  const open = shown !== 'none'
  const preview = previewStep(steps[0])
  const more = shown === 'first' && lines.length === 0 && (steps.length > 1 || preview !== steps[0])
  const toggle = () => setChosen(open ? 'none' : 'all')
  const showAll = () => setChosen('all')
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
        <View className={`gap-2 px-3.5 ${more ? 'pb-1' : 'pb-3.5'}`}>
          {(more ? [preview] : steps).map((step, i) => (
            <View key={i} className="flex-row gap-2.5">
              {exercise.is_custom ? null : <AppText variant="bodySemibold" className="min-w-3 text-sm leading-5" style={{ color: accent }}>{i + 1}</AppText>}
              <AppText variant="body" className="flex-1 text-sm leading-5">{step}</AppText>
            </View>
          ))}
          {more ? (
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
export function WeightTip({ tight }: { /** In the workout's slot, which has one height. */ tight?: boolean }) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  return (
    <View testID="weight-tip" className={`w-full flex-row gap-3 rounded-[14px] bg-brand-500/15 px-3.5 ${tight ? 'py-1' : 'py-3'}`}>
      <Lightbulb size={20} color={accent} />
      <AppText variant="body" numberOfLines={tight ? 4 : undefined} maxFontSizeMultiplier={tight ? 1.2 : undefined} className={`flex-1 ${tight ? 'text-[13px] leading-[17px]' : 'text-sm leading-5'}`}>
        <AppText variant="subheading" className={tight ? 'text-[13px] leading-[17px]' : 'text-sm'}>{t('workouts.active.weightTip.title')}</AppText> {t('workouts.active.weightTip.body')}
      </AppText>
    </View>
  )
}
