import type { TFunction } from 'i18next'
import { useId, useRef } from 'react'
import { Pressable, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AppText, Sheet, SheetHead, SheetButton, Toggle } from '../ui'
import { Trash2 } from '../ui/icons'
import { TOUCH_MIN, interactive } from '../ui/interaction'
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
  // Held from the press: by the time the sheet has gone, its owner may no longer say which set it was.
  const pendingRemove = useRef<(() => void) | undefined>(undefined)
  const closed = () => {
    const remove = pendingRemove.current
    pendingRemove.current = undefined
    remove?.()
  }
  const set = rpe || undefined
  return (
    <Sheet open={open} onClose={onClose} onClosed={closed} haptic="selection" labelledBy={headingId} width="sm">
      <SheetHead title={setLabel} sub={exerciseName} titleId={headingId} />
      <View className="gap-4 px-[22px]">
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
              onPress={() => { pendingRemove.current = onRemove; onClose() }}
            />
          ) : null}
          <SheetButton label={t('common.done')} variant="muted" onPress={onClose} />
        </View>
      </View>
    </Sheet>
  )
}

type Translate = TFunction
export type SetOrdinal = { warmup: boolean; ordinal: number }

// What a set is called on screen and to a screen reader: "Set 2", or "Warm-up 1".
export const setOrdinalLabel = (t: Translate, o: SetOrdinal): string =>
  t(o.warmup ? 'workouts.set.warmupNumbered' : 'workouts.set.numbered', { number: o.ordinal })

// The same name inside a sentence: "Complete set 2, Bench Press", "Next: Row, warm-up 1".
export const setOrdinalInline = (t: Translate, o: SetOrdinal): string =>
  t(o.warmup ? 'workouts.set.warmupNumberedInline' : 'workouts.set.numberedInline', { number: o.ordinal })
