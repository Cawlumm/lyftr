import { Platform } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ContentColumn } from '../ui/ContentColumn'
import { KeyboardAvoid } from '../ui/KeyboardAvoid'
import { OnboardingBody, type BodyProps } from './OnboardingBody'
import { OnboardingFooter, type FooterProps } from './OnboardingFooter'
import { OnboardingHeader, type HeaderProps } from './OnboardingHeader'

type Props = Omit<HeaderProps, 'skipDisabled'> & BodyProps & FooterProps

// The one scaffold every onboarding step is drawn in: header, body and footer, each a piece of its
// own so they can move separately. Copy comes in as props.
export function OnboardingStep({ step, total, onBack, onSkip, title, subtitle, children, cta, others, error, onRetry }: Props) {
  return (
    <SafeAreaView className="flex-1 bg-surface-base" edges={['top', 'bottom']}>
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        <KeyboardAvoid>
          <OnboardingHeader step={step} total={total} onBack={onBack} onSkip={onSkip} skipDisabled={cta?.busy} />
          <OnboardingBody title={title} subtitle={subtitle}>{children}</OnboardingBody>
          <OnboardingFooter cta={cta} others={others} error={error} onRetry={onRetry} />
        </KeyboardAvoid>
      </ContentColumn>
    </SafeAreaView>
  )
}
