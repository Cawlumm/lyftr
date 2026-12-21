import { Platform } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ContentColumn } from '../ui/ContentColumn'
import { KeyboardAvoid } from '../ui/KeyboardAvoid'
import { OnboardingBody, type BodyProps } from './OnboardingBody'
import { OnboardingFooter, type FooterProps } from './OnboardingFooter'
import { OnboardingHeader, type HeaderProps } from './OnboardingHeader'
import { useLayer } from '../ui/Arrive'

type Props = HeaderProps & BodyProps & FooterProps

// The one scaffold every onboarding step is drawn in: header, body and footer, each a piece of its
// own so they can move separately. Copy comes in as props.
export function OnboardingStep({ step, total, onBack, onSkip, title, subtitle, titleDelay, onWords, children, cta, others, error, onRetry }: Props) {
  // On the stage the page's colour is behind both steps, the one arriving and the one leaving.
  const staged = useLayer() !== null
  return (
    <SafeAreaView className={`flex-1 ${staged ? '' : 'bg-surface-base'}`} edges={['top', 'bottom']}>
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        <KeyboardAvoid>
          <OnboardingHeader step={step} total={total} onBack={onBack} onSkip={onSkip} />
          <OnboardingBody title={title} subtitle={subtitle} titleDelay={titleDelay} onWords={onWords}>{children}</OnboardingBody>
          <OnboardingFooter cta={cta} others={others} error={error} onRetry={onRetry} />
        </KeyboardAvoid>
      </ContentColumn>
    </SafeAreaView>
  )
}
