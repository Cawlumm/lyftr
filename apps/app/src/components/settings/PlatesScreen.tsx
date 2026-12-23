import { useId, useState } from 'react'
import { ActivityIndicator, Image, Platform, Pressable, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { formatNumber, plateArt, platesFor, uiMessage, useTranslation, weightShort, type PlateSet, type UiMessage } from '@lyftr/shared'
import { AppText, ErrorState, Icon, Muted, SettingsRow, Toast, interactive } from '../ui'
import { Check } from '../ui/icons'
import { NumberLine } from '../ui/NumberLine'
import { numberRule } from '../ui/numberLine'
import { orAway, PadFoot, usePad, useFoot } from '../ui/Pad'
import { Sheet, SheetHead } from '../ui/Sheet'
import { LOAD } from '../progress/liftArt'
import { useSettingsStore } from '../../lib/lyftr'
import { useTheme } from '../../theme/useTheme'
import { SettingsPage } from './SettingsPage'

// The plates that can be ticked, per unit; an owned size that is not here is listed too.
const OFFERED = { lbs: [45, 35, 25, 10, 5, 2.5, 1.25], kg: [25, 20, 15, 10, 5, 2.5, 1.25] } as const

export function PlatesScreen() {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const settings = useSettingsStore((s) => s.settings)
  const loaded = useSettingsStore((s) => s.loaded)
  const loadFailed = useSettingsStore((s) => s.loadFailed)
  const fetch = useSettingsStore((s) => s.fetch)
  const update = useSettingsStore((s) => s.update)
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null)
  // The bar as it is being changed in the sheet; saved once, when the sheet closes.
  const [bar, setBar] = useState<string | null>(null)
  const pad = usePad(['bar'])
  const typing = useFoot(pad).away
  const titleId = useId()

  const unit = settings.weight_unit
  const owned = platesFor(unit, settings)
  const sizes = [...new Set([...OFFERED[unit], ...owned.sizes])].sort((a, b) => b - a)

  const barRule = { ...numberRule('weight', { unit }), step: unit === 'kg' ? 2.5 : 5 }

  // Only this unit's set is sent. The store puts a refused one back.
  const save = (next: PlateSet) => {
    setFailure(null)
    update(unit === 'kg' ? { plates_kg: next } : { plates_lbs: next }).catch((cause) => setFailure({ cause }))
  }
  const toggle = (size: number) => {
    // From the store: two quick taps must both count.
    const now = platesFor(unit, useSettingsStore.getState().settings)
    Haptics.selectionAsync().catch(() => {})
    save({ bar: now.bar, sizes: now.sizes.includes(size) ? now.sizes.filter((s) => s !== size) : [...now.sizes, size].sort((a, b) => b - a) })
  }
  const closeBar = () => {
    const weight = Number(bar)
    setBar(null)
    pad.close()
    if (bar !== null && weight > 0 && weight !== owned.bar) save({ ...owned, bar: weight })
  }

  return (
    <View className="flex-1">
      <SettingsPage title={t('settings.plates.title')} subtitle={t('settings.plates.subtitle')}>
        {!loaded && !loadFailed ? (
          <ActivityIndicator color={accent} />
        ) : loadFailed ? (
          // A set ticked over defaults would be saved over the person's own.
          <ErrorState title={t('settings.plates.loadFailed')} message={t('settings.targets.loadFailedHint')} onRetry={() => { void fetch() }} />
        ) : (
          <>
            <SettingsRow label={t('settings.plates.bar')} value={`${formatNumber(owned.bar, { decimals: 2 })} ${weightShort(unit)}`} chevron onPress={() => setBar(String(owned.bar))} />
            <View className="flex-row flex-wrap gap-y-4">
              {sizes.map((size) => {
                const has = owned.sizes.includes(size)
                const art = LOAD[plateArt(size, unit)]
                const name = `${formatNumber(size, { decimals: 2 })} ${weightShort(unit)}`
                return (
                  <Pressable
                    key={size}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: has }}
                    {...(Platform.OS === 'web' ? { 'aria-checked': has } : {})}
                    accessibilityLabel={name}
                    onPress={() => toggle(size)}
                    className={`min-h-11 w-1/4 items-center gap-1 rounded-2xl py-1 active:opacity-70 ${interactive('hover:bg-surface-muted')}`}
                  >
                    <View className="h-[84px] items-center justify-center" style={{ opacity: has ? 1 : 0.35 }}>
                      <Image source={art.image} resizeMode="stretch" style={{ width: art.w * 0.5, height: (art.d + 4) * 0.5 }} />
                    </View>
                    <AppText variant="bodySemibold" color={has ? undefined : 'muted'}>{formatNumber(size, { decimals: 2 })}</AppText>
                    <View className="h-4">{has ? <Icon icon={Check} size="sm" color={accent} strokeWidth={3} /> : null}</View>
                  </Pressable>
                )
              })}
            </View>
            <Muted>{t('settings.plates.hint', { unit: weightShort(unit) })}</Muted>
          </>
        )}
        <Sheet open={bar !== null} onClose={orAway(pad, closeBar)} haptic="selection" labelledBy={titleId} width="sm">
          <SheetHead title={t('settings.plates.bar')} titleId={titleId} onClose={typing ? undefined : closeBar} />
          <NumberLine
            rule={barRule}
            value={bar ?? String(owned.bar)}
            onChange={setBar}
            name={t('settings.plates.bar')}
            unit={weightShort(unit)}
            pad={pad}
            id="bar"
          />
          <PadFoot pad={pad} onPress={closeBar} onlyTyping />
        </Sheet>
      </SettingsPage>
      {failure ? (
        <Toast variant="error" title={t('settings.saveFailed')} description={uiMessage({ key: 'settings.saveFailedHint', cause: failure.cause } as UiMessage)} onDismiss={() => setFailure(null)} />
      ) : null}
    </View>
  )
}
