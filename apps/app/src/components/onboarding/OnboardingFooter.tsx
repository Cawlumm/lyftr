import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { useTranslation } from '@lyftr/shared'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { AlertCircle, ArrowRight, type LucideIcon } from '../ui/icons'
import { AppText } from '../ui/Typography'
import { semanticInk } from '../../theme/theme'
import { useTheme } from '../../theme/useTheme'
import { useChrome } from './useLeaving'

const FADE = 28

export interface FooterAction {
  label: string
  onPress: () => void
  disabled?: boolean
  busy?: boolean
}

export interface FooterProps {
  /** Omit while the step is working on its own (the building step): there is nothing to press yet. */
  cta?: FooterAction & { /** Shows the arrow after the label. */ arrow?: boolean; /** A glyph before the label. */ icon?: LucideIcon }
  /** The quieter ways on, under the call to action, in order. */
  others?: readonly FooterAction[]
  /** What went wrong, above the action it came from; Try again runs `onRetry`. */
  error?: string | null
  onRetry?: () => void
}

// The bottom of every step, pinned above the keyboard: what went wrong, the one thing to do, and
// the quiet alternatives.
export function OnboardingFooter({ cta, others = [], error, onRetry }: FooterProps) {
  const { t } = useTranslation()
  const chrome = useChrome()
  const { isDark, colors } = useTheme()
  const ink = semanticInk[isDark ? 'dark' : 'light'].error
  return (
    <Animated.View style={chrome}>
      {/* What scrolls fades out over the buttons, so a page with more on it shows that it has. */}
      <LinearGradient pointerEvents="none" colors={[`${colors.base}00`, colors.base]} style={{ position: 'absolute', left: 0, right: 0, top: -FADE, height: FADE }} />
      <View className={`gap-3 pt-3 ${others.length > 0 ? 'pb-2' : 'pb-5'}`}>
        {error ? (
          <View className="flex-row items-center justify-center gap-2">
            <View accessibilityRole="alert" className={`shrink flex-row items-center gap-2 ${onRetry ? 'flex-1' : ''}`}>
              <Icon icon={AlertCircle} size={16} color={ink} />
              <AppText variant="bodySemibold" className={`shrink text-sm ${onRetry ? '' : 'text-center'}`} style={{ color: ink }} numberOfLines={3}>{error}</AppText>
            </View>
            {onRetry ? <Button variant="secondary" size="sm" title={t('common.tryAgain')} onPress={onRetry} /> : null}
          </View>
        ) : null}
        {cta ? (
          <Button
            size="pill"
            title={cta.label}
            onPress={cta.onPress}
            disabled={cta.disabled}
            loading={cta.busy}
            loadingTitle={cta.label}
            numberOfLines={1}
            icon={cta.icon}
            trailingIcon={cta.arrow === false || cta.icon ? undefined : ArrowRight}
          />
        ) : null}
        {others.length > 0 ? (
          <View>
            {others.map((o) => (
              <Button key={o.label} variant="ghost" size="sm" onSky title={o.label} onPress={o.onPress} disabled={o.disabled} loading={o.busy} loadingTitle={o.label} />
            ))}
          </View>
        ) : null}
      </View>
    </Animated.View>
  )
}
