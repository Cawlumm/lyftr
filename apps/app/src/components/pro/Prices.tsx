// The three prices in one slider, and one button that buys the picked one and says all of its price. Free
// days are spoken of only where the store gives them to this person (Product.trialDays).
// No price is compared with another.
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, Platform, Pressable, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { addDays, formatDayInYear, todayStr, useTranslation } from '@lyftr/shared'
import { AppText, COMPACT_MAX_FONT_SCALE, Skeleton, interactive } from '../ui'
import { webToggle } from '../ui/interaction'
import { haptic } from '../../lib/haptics'
import { useMotion } from '../../lib/useMotion'
import { PRO_MOTION } from '../../theme/lyftrMotion'
import { useTheme } from '../../theme/useTheme'
import type { Product, ProductId } from '../../shop'
import { INK, YELLOW } from './colors'
import { byStore } from './words'

const PLANS = [
  { id: 'pro_yearly', name: 'pro.plans.yearly', line: 'pro.yearly', after: 'pro.renewsYearly' },
  { id: 'pro_monthly', name: 'pro.plans.monthly', line: 'pro.monthly', after: 'pro.renewsMonthly' },
  { id: 'pro_once', name: 'pro.plans.once', line: 'pro.once', after: 'pro.neverRenews' },
] as const satisfies readonly { id: ProductId; name: string; line: string; after: string }[]

const PAD = 4
const EDGE = 2

type Plan = (typeof PLANS)[number] & Omit<Product, 'id'>

export interface Plans {
  /** Null while the store has not said its prices. */
  plans: Plan[] | null
  plan: Plan | null
  pick: (id: ProductId) => void
}

/** The prices there are, and the picked one. `only`: one alone, as for a subscriber who buys it once. */
export function usePlans(products: Product[] | null, only?: ProductId): Plans {
  const [picked, pick] = useState<ProductId>('pro_yearly')
  const plans = products && PLANS.flatMap((plan) => {
    const product = products.find((p) => p.id === plan.id)
    return product?.price && (!only || plan.id === only) ? [{ ...plan, price: product.price, trialDays: product.trialDays }] : []
  })
  return { plans, plan: plans?.find((p) => p.id === picked) ?? plans?.[0] ?? null, pick }
}

/** A purchase or a restore on its way. */
type Busy = ProductId | 'restore' | null

/** The plans beside each other; nothing where there is one to choose from. */
export function PlanPicker({ plans: { plans, plan, pick }, busy }: { plans: Plans; busy: Busy }) {
  // As tall as the prices, so nothing moves when they come.
  if (!plans) return <Skeleton height={74} radius={22} />
  return plan && plans.length > 1 ? <Slider plans={plans} picked={plan.id} onPick={pick} disabled={!!busy} /> : null
}

/** The button that buys the picked plan, and under it all that it will cost. */
export function BuyPlan({ plans: { plans, plan }, busy, onBuy }: { plans: Plans; busy: Busy; onBuy: (id: ProductId) => void }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  if (!plans) {
    return (
      <View className="gap-2" testID="prices-coming">
        <Skeleton height={64} radius={32} />
        <View className="h-[19px]" />
      </View>
    )
  }
  if (!plan) return null
  const days = plan.trialDays
  const line = days ? t('pro.trial.try', { count: days }) : t(plan.line, { price: plan.price })
  const after = days ? t(byStore('trial.then'), { price: t(plan.line, { price: plan.price }), date: formatDayInYear(addDays(todayStr(), days)) }) : t(plan.after)
  // The plan with free days has more to say: its room is held, so that no plan moves under the finger.
  const roomy = plans.some((p) => p.trialDays)
  return (
    <View className="gap-2">
      <Pressable
        testID="buy"
        accessibilityRole="button"
        accessibilityLabel={`${line}. ${after}`}
        accessibilityState={{ disabled: !!busy, busy: busy === plan.id }}
        disabled={!!busy}
        onPress={() => onBuy(plan.id)}
        className={`min-h-[64px] items-center justify-center rounded-full bg-cta px-4 py-2 active:opacity-70 ${busy === 'restore' ? 'opacity-40' : ''} ${interactive('hover:opacity-90', { disabled: !!busy })}`}
      >
        {busy === plan.id ? <ActivityIndicator color={colors.ctaInk} /> : (
          <AppText role="none" variant="heading" className="text-center font-display-heavy text-[23px] leading-[28px]" style={{ color: colors.ctaInk }}>{line}</AppText>
        )}
      </Pressable>
      <View className={roomy ? 'min-h-[44px]' : ''}>
        <AppText variant={days ? 'body' : 'caption'} color={days ? 'primary' : 'secondary'} className="text-center" aria-live="polite">{after}</AppText>
      </View>
    </View>
  )
}

function Slider({ plans, picked, onPick, disabled }: { plans: Plan[]; picked: ProductId; onPick: (id: ProductId) => void; disabled: boolean }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { reduced } = useMotion()
  const [width, setWidth] = useState(0)
  const radios = useRef<(ComponentRef<typeof View> | null)[]>([])
  const at = plans.findIndex((p) => p.id === picked)
  // It only has to be measured to move: at rest it is a share of the slider, there from the first frame.
  const cell = Math.max(0, width - 2 * (PAD + EDGE)) / plans.length
  const thumb = useSharedValue(at)
  useEffect(() => {
    thumb.value = reduced ? at : withTiming(at, PRO_MOTION.slide)
  }, [at, reduced, thumb])
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: thumb.value * cell }] }))
  // One size for the three, by the longest: "R$ 149,90" has a third of a 320 px phone.
  const longest = Math.max(...plans.map((p) => p.price.length))
  const size = longest > 8 ? 'text-[15px] leading-[20px]' : longest > 6 ? 'text-[17px] leading-[22px]' : 'text-[19px] leading-[24px]'

  const pick = (i: number) => {
    if (disabled || i === at) return
    haptic.select()
    onPick(plans[i].id)
  }
  // The arrow keys move within a radio group, and the focus goes along.
  const keys = (i: number) => {
    const toggle = webToggle(i === at, () => pick(i)) as { onKeyDown?: (e: { key: string; preventDefault: () => void }) => void }
    if (Platform.OS !== 'web') return {}
    return {
      ...toggle,
      tabIndex: i === at ? 0 : -1,
      onKeyDown: (e: { key: string; preventDefault: () => void }) => {
        const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key]
        if (!step) { toggle.onKeyDown?.(e); return }
        e.preventDefault()
        const next = (i + step + plans.length) % plans.length
        pick(next)
        radios.current[next]?.focus()
      },
    }
  }

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('pro.plans.ask')}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      className="flex-row rounded-[22px] border-surface-border"
      style={{ padding: PAD, borderWidth: EDGE }}
    >
      <View pointerEvents="none" className="absolute" style={{ left: PAD, right: PAD, top: PAD, bottom: PAD }}>
        <Animated.View testID="plan-thumb" style={[{ height: '100%', width: `${100 / plans.length}%`, borderRadius: 17, backgroundColor: YELLOW }, moved]} />
      </View>
      {plans.map((plan, i) => {
        const on = i === at
        return (
          <Pressable
            key={plan.id}
            ref={(view) => { radios.current[i] = view }}
            testID={plan.id}
            accessibilityRole="radio"
            accessibilityLabel={`${t(plan.name)}, ${plan.price}`}
            accessibilityState={{ checked: on, disabled }}
            disabled={disabled}
            onPress={() => pick(i)}
            {...keys(i)}
            className={`min-h-[62px] min-w-0 flex-1 items-center justify-center rounded-[17px] px-0.5 py-1 active:opacity-70 ${disabled && !on ? 'opacity-40' : ''} ${interactive('hover:opacity-80', { disabled })}`}
          >
            <AppText role="none" variant="subheading" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-center text-[14px] leading-[19px]" style={{ color: on ? INK : colors.txSecondary }}>{t(plan.name)}</AppText>
            <AppText role="none" variant="heading" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className={`text-center font-display-heavy ${size}`} style={{ color: on ? INK : colors.txPrimary }}>{plan.price}</AppText>
          </Pressable>
        )
      })}
    </View>
  )
}
