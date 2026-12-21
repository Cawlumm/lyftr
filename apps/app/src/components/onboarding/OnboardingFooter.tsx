import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { ArrowRight, type LucideIcon } from '../ui/icons'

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
  return (
    <View className={`gap-3 pt-3 ${others.length > 0 ? 'pb-2' : 'pb-5'}`}>
      {error ? (
        <View className="gap-2">
          <Alert variant="error" size="compact">{error}</Alert>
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
            <Button key={o.label} variant="ghost" size="sm" title={o.label} onPress={o.onPress} disabled={o.disabled} loading={o.busy} loadingTitle={o.label} />
          ))}
        </View>
      ) : null}
    </View>
  )
}
