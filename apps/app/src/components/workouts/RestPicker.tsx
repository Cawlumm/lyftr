import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { Clock, Minus, Pencil, Plus, TimerOff } from '../ui/icons'
import type { LucideIcon } from '../ui/icons'
import { sanitizeNumericInput, useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { FIELD_FOCUS_RING, interactive, NO_INPUT_OUTLINE } from '../ui/interaction'

interface Props {
  value: number
  onChange: (secs: number) => void
}

const PRESETS = [0, 60, 90, 120, 180]
const SEGMENTS: { v: number; Icon: LucideIcon }[] = [
  { v: 0, Icon: TimerOff },
  { v: 60, Icon: Clock },
  { v: 90, Icon: Clock },
  { v: 120, Icon: Clock },
  { v: 180, Icon: Clock },
]

const clamp = (n: number) => Math.max(0, Math.min(3600, n))

// Port of web/components/RestPicker.tsx: one connected segmented bar (Off · presets ·
// Custom); Custom reveals a ±5 seconds row. Hand-rolled rather than
// ui/SegmentedControl — that primitive has no icon slot and can't express the sticky
// Custom segment (active while `value` is non-preset OR the user just tapped it).
// Haptics follow the kit idioms: selection tick per segment, light impact per ± step.
// The seconds TextInput has no focus-reactive styling → no re-render on focus
// (Fabric-safe by construction).
export function RestPicker({ value, onChange }: Props) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const isCustom = !PRESETS.includes(value)
  const [showCustom, setShowCustom] = useState(false)
  const customActive = isCustom || showCustom

  const pick = (v: number) => {
    Haptics.selectionAsync().catch(() => {})
    setShowCustom(false)
    onChange(v)
  }
  const step = (delta: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    onChange(clamp(value + delta))
  }

  // RN has no divide-x: every segment but the last carries a right border.
  const seg = (active: boolean, last = false) =>
    `flex-1 items-center justify-center gap-1 py-2 ${last ? '' : 'border-r border-surface-border'} ${
      active ? 'bg-cta' : 'bg-surface-muted'
    } ${interactive(active ? '' : 'hover:bg-surface-border', { inset: true })}`
  const segText = (active: boolean) =>
    `font-sans-semibold text-[11px] ${active ? 'text-cta-ink' : 'text-tx-secondary'}`

  return (
    <View>
      <View className="flex-row overflow-hidden rounded-xl border border-surface-border">
        {SEGMENTS.map(({ v, Icon }) => {
          const active = !customActive && value === v
          return (
            <Pressable
              key={v}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => pick(v)}
              className={seg(active)}
            >
              <Icon size={13} color={active ? colors.ctaInk : colors.txSecondary} strokeWidth={2.2} />
              <Text className={segText(active)}>{v === 0 ? t('workouts.rest.off') : t('common.duration.seconds', { value: v })}</Text>
            </Pressable>
          )
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: customActive }}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {})
            setShowCustom(true)
          }}
          className={seg(customActive, true)}
        >
          <Pencil size={13} color={customActive ? colors.ctaInk : colors.txSecondary} strokeWidth={2.2} />
          <Text className={segText(customActive)}>{isCustom ? t('common.duration.seconds', { value }) : t('workouts.rest.custom')}</Text>
        </Pressable>
      </View>

      {customActive && (
        <View className="mt-3 flex-row items-center justify-center gap-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('workouts.rest.stepDown5Spoken')}
            onPress={() => step(-5)}
            className="h-11 w-11 items-center justify-center rounded-xl border border-surface-border bg-surface-muted active:scale-95"
          >
            <Minus size={16} color={colors.txSecondary} />
          </Pressable>
          <View className={`h-11 w-28 flex-row items-center rounded-lg border border-surface-border bg-surface-overlay px-3 ${FIELD_FOCUS_RING}`}>
            <TextInput
              value={String(value)}
              onChangeText={(raw) => onChange(clamp(Number(sanitizeNumericInput(raw, 'numeric')) || 0))}
              keyboardType="number-pad"
              returnKeyType="done"
              selectTextOnFocus
              accessibilityLabel={t('workouts.rest.secondsLabel')}
              placeholderTextColor={colors.txMuted}
              className="flex-1 py-0 text-center font-sans-semibold text-base text-tx-primary"
              style={[{ fontVariant: ['tabular-nums'] }, NO_INPUT_OUTLINE]}
            />
            <Text className="font-sans text-xs text-tx-muted">{t('workouts.rest.secondsUnit')}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('workouts.rest.stepUp5Spoken')}
            onPress={() => step(5)}
            className="h-11 w-11 items-center justify-center rounded-xl border border-surface-border bg-surface-muted active:scale-95"
          >
            <Plus size={16} color={colors.txSecondary} />
          </Pressable>
        </View>
      )}
    </View>
  )
}
