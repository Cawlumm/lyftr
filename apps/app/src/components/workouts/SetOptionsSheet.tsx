import type { TFunction } from 'i18next'
import { useId, useRef, useState } from 'react'
import { Platform, Pressable, TextInput, View } from 'react-native'
import { formatRpe, useTranslation } from '@lyftr/shared'
import { AppText, Sheet, SheetButton, Toggle } from '../ui'
import { MoreVertical, Trash2 } from '../ui/icons'
import { Icon } from '../ui/Icon'
import { TOUCH_MIN, interactive, touchTarget } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'
import { RpeChips } from './RpeChips'

interface SheetProps {
  open: boolean
  onClose: () => void
  /** What the sheet is about: "Set 2" or "Warm-up 1". */
  setLabel: string
  exerciseName: string
  isWarmup: boolean
  rpe: number | undefined
  onWarmupChange: (on: boolean) => void
  onRpeChange: (rpe: number | undefined) => void
  /** Without it there is no Remove row. It runs once the sheet has fully gone. */
  onRemove?: () => void
}

// The per-set menu: warm-up on/off, RPE, and Remove. Changes apply as they are made; Done only
// closes. One Sheet so a phone gets a bottom sheet and a wide web screen a dialog.
export function SetOptionsSheet({
  open, onClose, setLabel, exerciseName, isWarmup, rpe, onWarmupChange, onRpeChange, onRemove,
}: SheetProps) {
  const { t } = useTranslation()
  const headingId = useId()
  const pendingRemove = useRef(false)
  const closed = () => {
    if (!pendingRemove.current) return
    pendingRemove.current = false
    onRemove?.()
  }
  const set = rpe || undefined
  return (
    <Sheet open={open} onClose={onClose} onClosed={closed} haptic="selection" labelledBy={headingId} width="sm">
      <View className="gap-4 px-6">
        <View nativeID={headingId} className="items-center">
          <AppText variant="label" color="muted" className="uppercase" numberOfLines={1} style={{ letterSpacing: 1.5 }}>{exerciseName}</AppText>
          <AppText variant="heading" className="mt-0.5 text-center">{setLabel}</AppText>
        </View>

        <View className="min-h-11 flex-row items-center gap-3">
          {/* The label is a convenience tap target; the switch beside it is the one control assistive tech and the keyboard reach. */}
          <Pressable
            onPress={() => onWarmupChange(!isWarmup)}
            accessible={false}
            importantForAccessibility="no"
            focusable={false}
            tabIndex={-1}
            className="min-h-11 flex-1 justify-center"
          >
            <AppText variant="bodySemibold">{t('workouts.set.warmupToggle')}</AppText>
          </Pressable>
          <Toggle value={isWarmup} onValueChange={onWarmupChange} accessibilityLabel={t('workouts.set.warmupToggle')} />
        </View>

        <View className="gap-2">
          <View className="min-h-11 flex-row items-center justify-between gap-3">
            <View className="min-w-0 flex-1">
              <AppText variant="bodySemibold">{t('workouts.set.rpe')}</AppText>
              <AppText variant="caption" color="muted">{t('workouts.set.rpeHint')}</AppText>
            </View>
            {set != null ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => onRpeChange(undefined)}
                style={{ minHeight: TOUCH_MIN, minWidth: TOUCH_MIN }}
                className={`items-center justify-center rounded-lg px-2 active:opacity-60 ${interactive('hover:opacity-70')}`}
              >
                <AppText variant="bodySemibold" color="brand">{t('workouts.set.rpeClear')}</AppText>
              </Pressable>
            ) : null}
          </View>
          <RpeChips value={set} onChange={onRpeChange} />
        </View>

        <View className="gap-3">
          {onRemove ? (
            <SheetButton
              label={t('workouts.form.removeSet')}
              icon={Trash2}
              variant="destructive"
              onPress={() => { pendingRemove.current = true; onClose() }}
            />
          ) : null}
          <SheetButton label={t('common.done')} variant="muted" onPress={onClose} />
        </View>
      </View>
    </Sheet>
  )
}

interface ButtonProps extends Omit<SheetProps, 'open' | 'onClose'> {
  /** icon: the bare button in a set row. text: a labelled button that echoes the state (gym mode). */
  variant: 'icon' | 'text'
}

type Translate = TFunction
export type SetOrdinal = { warmup: boolean; ordinal: number }

// What a set is called on screen and to a screen reader: "Set 2", or "Warm-up 1".
export const setOrdinalLabel = (t: Translate, o: SetOrdinal): string =>
  t(o.warmup ? 'workouts.set.warmupNumbered' : 'workouts.set.numbered', { number: o.ordinal })

// The same name inside a sentence: "Complete set 2, Bench Press", "Next: Row, warm-up 1".
export const setOrdinalInline = (t: Translate, o: SetOrdinal): string =>
  t(o.warmup ? 'workouts.set.warmupNumberedInline' : 'workouts.set.numberedInline', { number: o.ordinal })

// The state a set carries, in words: "Warm-up · RPE 8". Empty for a plain set.
export function setOptionsSummary(t: Translate, isWarmup: boolean, rpe: number | undefined): string {
  return [isWarmup ? t('workouts.set.warmup') : '', rpe ? t('workouts.set.rpeValue', { value: formatRpe(rpe) }) : ''].filter(Boolean).join(' · ')
}

// Android hands window focus back to the last focused EditText when the Modal closes, which
// reopens the keyboard under the sheet's result. Blurring before the sheet opens leaves nothing
// to give it back to. Web restores focus to the opener itself.
const blurFocusedField = () => {
  if (Platform.OS === 'web') return
  TextInput.State.currentlyFocusedInput()?.blur()
}

// The ⋮ that opens SetOptionsSheet. It owns the open state, so a row only passes the set's state.
export function SetOptionsButton({ variant, ...rest }: ButtonProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const label = t('workouts.set.optionsFor', { set: rest.setLabel, name: rest.exerciseName })
  const openSheet = () => { blurFocusedField(); setOpen(true) }
  const hit = touchTarget(36, 44)
  const summary = setOptionsSummary(t, rest.isWarmup, rest.rpe)
  return (
    <>
      {variant === 'icon' ? (
        <Pressable
          onPress={openSheet}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ expanded: open }}
          className={hit.outer}
          style={hit.style}
        >
          <View className={`h-11 w-9 items-center justify-center rounded-lg group-hover/hit:bg-surface-muted ${hit.inner}`}>
            <Icon icon={MoreVertical} size="sm" color={colors.txMuted} />
          </View>
        </Pressable>
      ) : (
        <Pressable
          onPress={openSheet}
          accessibilityRole="button"
          accessibilityLabel={summary ? `${label}, ${summary}` : label}
          accessibilityState={{ expanded: open }}
          className={`min-h-11 flex-row items-center justify-center gap-1.5 rounded-lg px-3 active:opacity-60 ${interactive('hover:opacity-70')}`}
        >
          <Icon icon={MoreVertical} size="sm" color={colors.txMuted} />
          <AppText variant="caption" color="muted">{summary || t('workouts.set.options')}</AppText>
        </Pressable>
      )}
      <SetOptionsSheet {...rest} open={open} onClose={() => setOpen(false)} />
    </>
  )
}
