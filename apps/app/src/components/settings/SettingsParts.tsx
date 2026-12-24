import { useId, useState, type ReactNode } from 'react'
import { Image, Platform, Pressable, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import * as Haptics from 'expo-haptics'
import { fmtClock, platesFor, plateArt, useTranslation, type ThemeChoice, type UserSettings } from '@lyftr/shared'
import { AppText, interactive } from '../ui'
import { NumberLine } from '../ui/NumberLine'
import { orAway, PadFoot, usePad, useFoot } from '../ui/Pad'
import { numberRule } from '../ui/numberLine'
import { Sheet, SheetHead } from '../ui/Sheet'
import { LOAD } from '../progress/liftArt'
import { palettes } from '../../theme/theme'
import { useTheme } from '../../theme/useTheme'

/** A name with its control beside it; the control takes a line of its own when the text is large. */
export function InlineRow({ label, children, divider }: { label: string; children: ReactNode; divider?: boolean }) {
  return (
    <View className={`min-h-16 flex-row flex-wrap items-center gap-x-3 gap-y-1 py-2 ${divider ? 'border-t border-surface-border' : ''}`}>
      <AppText variant="bodySemibold" className="min-w-[86px] grow">{label}</AppText>
      <View className="min-w-[200px] shrink grow-0 basis-[218px]">{children}</View>
    </View>
  )
}

// Each look as the sky it draws; the phone's own is half of each.
const SKY: Record<'light' | 'dark', readonly [string, string]> = {
  light: ['#a9d8f7', '#f4f9fd'],
  dark: ['#1b3f74', '#0b1530'],
}

export function LookPicker({ value, onChange }: { value: ThemeChoice; onChange: (v: ThemeChoice) => void }) {
  const { t } = useTranslation()
  const options: { value: ThemeChoice; label: string }[] = [
    { value: 'system', label: t('settings.look.system') },
    { value: 'light', label: t('settings.look.light') },
    { value: 'dark', label: t('settings.look.dark') },
  ]
  return (
    <View role="radiogroup" accessibilityLabel={t('settings.look.colours')} className="flex-row gap-2 pt-2">
      {options.map((o) => {
        const on = o.value === value
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            {...(Platform.OS === 'web' ? { 'aria-checked': on } : {})}
            accessibilityLabel={o.label}
            onPress={() => {
              if (on) return
              Haptics.selectionAsync().catch(() => {})
              onChange(o.value)
            }}
            className={`min-h-11 flex-1 items-center gap-1 rounded-[22px] active:opacity-70 ${interactive('hover:opacity-90')}`}
          >
            <View className={`w-full rounded-[22px] border-2 p-0.5 ${on ? 'border-tx-primary' : 'border-transparent'}`}>
              <View className="h-[66px] w-full overflow-hidden rounded-[18px] border border-surface-border">
                {o.value === 'system' ? (
                  <View className="flex-1 flex-row">
                    <View style={{ flex: 1, backgroundColor: SKY.light[0] }} />
                    <View style={{ flex: 1, backgroundColor: SKY.dark[0] }} />
                  </View>
                ) : (
                  <LinearGradient colors={SKY[o.value]} style={{ flex: 1 }} />
                )}
                <View className="absolute bottom-2.5 h-3 w-10 self-center rounded-full" style={{ backgroundColor: o.value === 'dark' ? palettes.dark.cta : palettes.light.cta }} />
              </View>
            </View>
            <AppText variant="caption" color="primary" className="text-center font-sans-semibold">{o.label}</AppText>
          </Pressable>
        )
      })}
    </View>
  )
}

export const REST_PRESETS = [60, 90, 120, 180]
const REST_MAX = 3600
const OTHER = 'other'
const REST_RULE = { ...numberRule('rest'), step: 5 }

/** The usual rest: the four lengths used most, and any other on the number line. */
export function RestChips({ value, onChange }: { value: number; onChange: (seconds: number) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const pad = usePad(['rest'])
  const typing = useFoot(pad).away
  const titleId = useId()
  const { colors } = useTheme()
  const other = !REST_PRESETS.includes(value)
  const close = () => { setOpen(false); pad.close() }
  const chip = (key: string, label: string, on: boolean, press: () => void, name?: string) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      {...(Platform.OS === 'web' ? { 'aria-pressed': on } : {})}
      accessibilityLabel={name}
      onPress={() => { Haptics.selectionAsync().catch(() => {}); press() }}
      className={`min-h-[44px] min-w-[60px] flex-grow items-center justify-center rounded-full border px-3 active:opacity-70 ${on ? 'border-transparent bg-cta' : 'border-surface-border'} ${interactive(on ? '' : 'hover:bg-surface-muted')}`}
    >
      <AppText variant="bodySemibold" style={on ? { color: colors.ctaInk } : undefined}>{label}</AppText>
    </Pressable>
  )
  return (
    <View role="group" accessibilityLabel={t('settings.workout.defaultRest.label')} className="flex-row flex-wrap gap-2 pb-3">
      {REST_PRESETS.map((s) => chip(String(s), fmtClock(s), value === s, () => onChange(s)))}
      {chip(OTHER, other ? fmtClock(value) : t('settings.workout.defaultRest.other'), other, () => setOpen(true), other ? `${t('settings.workout.defaultRest.other')}, ${fmtClock(value)}` : undefined)}
      <Sheet open={open} onClose={orAway(pad, close)} haptic="selection" labelledBy={titleId} width="sm">
        <SheetHead title={t('settings.workout.defaultRest.label')} titleId={titleId} onClose={typing ? undefined : close} />
        <NumberLine
          rule={REST_RULE}
          value={String(value)}
          onChange={(v) => onChange(Math.max(0, Math.min(REST_MAX, Number(v) || 0)))}
          name={t('settings.workout.defaultRest.label')}
          unit=""
          pad={pad}
          id="rest"
        />
        <PadFoot pad={pad} onPress={close} onlyTyping />
      </Sheet>
    </View>
  )
}

/** The plates owned, drawn small beside their name. */
export function PlatePictures({ unit, settings }: { unit: 'lbs' | 'kg'; settings: UserSettings }) {
  const sizes = [...platesFor(unit, settings).sizes].sort((a, b) => b - a).slice(0, 7)
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden className="flex-row items-center">
      {sizes.map((size) => {
        const p = LOAD[plateArt(size, unit)]
        return <Image key={size} source={p.image} resizeMode="stretch" style={{ width: p.w * 0.34, height: (p.d + 4) * 0.34 }} />
      })}
    </View>
  )
}
