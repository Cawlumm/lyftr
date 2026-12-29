import { useEffect, useId, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useTranslation, weightShort } from '@lyftr/shared'
import * as Haptics from 'expo-haptics'
import { useSettingsStore } from '../../lib/lyftr'
import { useUnitAsk, useUnitKnown } from '../../lib/useUnitKnown'
import { Sheet, SheetHead } from '../ui/Sheet'
import { interactive } from '../ui/interaction'
import { AppText } from '../ui/Typography'

// "Do you lift in kg or lb?", for a weight field that would otherwise guess. The answer is kept on
// this phone and gives way to the account's own unit when that arrives.
export function UnitQuestion({ titleId }: { titleId?: string }) {
  const { t } = useTranslation()
  const assumeUnit = useSettingsStore((s) => s.assumeUnit)
  return (
    <View>
      <SheetHead title={t('unitQuestion.title')} titleId={titleId} />
      <View className="px-[22px]">
        <AppText variant="body" color="secondary" className="mb-4">{t('unitQuestion.body')}</AppText>
        <View className="flex-row gap-3">
          {(['kg', 'lbs'] as const).map((unit) => (
            <Pressable
              key={unit}
              accessibilityRole="button"
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); assumeUnit(unit) }}
              className={`min-h-[96px] flex-1 items-center justify-center rounded-3xl bg-brand-500/10 active:opacity-70 ${interactive('hover:bg-brand-500/20')}`}
            >
              <AppText variant="title">{weightShort(unit)}</AppText>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  )
}

// A read a little over the start's two seconds must not raise the question only to take it away.
export const ASK_AFTER_MS = 1500

// The screen's one sheet for the question: up when a screen with weight fields is in front and the
// unit is unknown, and again when a locked field is pressed. Closing it leaves the rest usable.
// `quiet`: the page behind could not load, and a question must not cover that. A press on a locked
// field still asks.
export function UnitAsk({ quiet = false }: { quiet?: boolean }) {
  return useUnitKnown() ? null : <Asking quiet={quiet} />
}

function Asking({ quiet }: { quiet: boolean }) {
  const titleId = useId()
  const focused = useIsFocused()
  const asking = useUnitAsk((s) => s.asking)
  const ask = useUnitAsk((s) => s.ask)
  useEffect(() => {
    if (!focused || quiet) return
    const timer = setTimeout(() => ask(true), ASK_AFTER_MS)
    // A locked field pressed first has already asked, and closing that must stay closed.
    const off = useUnitAsk.subscribe((s) => { if (s.asking) clearTimeout(timer) })
    return () => {
      clearTimeout(timer)
      off()
      ask(false)
    }
  }, [focused, quiet, ask])
  return (
    <Sheet open={focused && asking} onClose={() => ask(false)} haptic="selection" labelledBy={titleId} width="sm">
      <UnitQuestion titleId={titleId} />
    </Sheet>
  )
}

// Over a field that must not take a number yet: the press asks instead. The caller also makes the
// field read only, for a keyboard that gets to it some other way.
export function UnitLock({ locked, className, children }: { locked: boolean; className?: string; children: ReactNode }) {
  const { t } = useTranslation()
  const ask = useUnitAsk((s) => s.ask)
  if (!locked) return <>{children}</>
  return (
    <View className={className}>
      <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className={className}>
        {children}
      </View>
      <Pressable
        testID="unit-lock"
        accessibilityRole="button"
        accessibilityLabel={t('unitQuestion.ask')}
        onPress={() => ask(true)}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      />
    </View>
  )
}
