import { Platform } from 'react-native'
import { ContentColumn } from '../ui/ContentColumn'
import { KeyboardAvoid } from '../ui/KeyboardAvoid'
import { SafePage } from '../ui/SafePage'
import { OnboardingBody, type BodyProps } from './OnboardingBody'
import { OnboardingFooter, type FooterProps } from './OnboardingFooter'
import { OnboardingHeader, type HeaderProps } from './OnboardingHeader'
import { useLayer } from '../ui/Arrive'
import { STEP_MOTION } from '../../theme/lyftrMotion'

type Props = HeaderProps & BodyProps & FooterProps

// The one scaffold every onboarding step is drawn in: header, body and footer, each a piece of its
// own so they can move separately. Copy comes in as props.
export function OnboardingStep({ step, total, onBack, onSkip, bar, title, subtitle, titleDelay, middle, onWords, children, cta, others, error, onRetry }: Props) {
  // On the stage the page's colour is behind both steps, the one arriving and the one leaving.
  const layer = useLayer()
  const staged = layer !== null
  // An answer flies across the top of the page to the bar, over where the next question stands.
  const words = titleDelay === undefined && step !== undefined && layer?.arrives && !layer.quiet ? STEP_MOTION.heading : null
  return (
    <SafePage className={staged ? '' : 'bg-surface-base'}>
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        <KeyboardAvoid>
          <OnboardingHeader step={step} total={total} onBack={onBack} onSkip={onSkip} bar={bar} />
          <OnboardingBody title={title} subtitle={subtitle} titleDelay={words?.delay ?? titleDelay} titleFadeMs={words?.fadeMs} middle={middle} onWords={onWords}>{children}</OnboardingBody>
          <OnboardingFooter cta={cta} others={others} error={error} onRetry={onRetry} />
        </KeyboardAvoid>
      </ContentColumn>
    </SafePage>
  )
}
