import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslation } from '@lyftr/shared'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { ArrowRight, type LucideIcon } from '../ui/icons'
import { useChrome } from './useLeaving'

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
  return (
    <Animated.View style={chrome}>
      <View className={`gap-3 pt-3 ${others.length > 0 ? 'pb-2' : 'pb-5'}`}>
        {error ? (
          <View className="flex-row items-center gap-2">
            <View className="flex-1"><Alert variant="error" size="compact">{error}</Alert></View>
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
