import type { ReactNode } from 'react'
import { Linking, Platform, Text } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { Checkbox, linkProps } from '../ui'
import { useTheme } from '../../theme/useTheme'

// A marker the translated sentence carries in place of each link, so a language may put the
// two words wherever its grammar wants them.
const MARK = '\u0001'

// react-native-web renders the anchor from href; these make it open beside the app.
const WEB_LINK_ATTRS = (Platform.OS === 'web' ? { hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } } : {}) as object

function openOutside(url: string) {
  if (Platform.OS === 'web') window.open(url, '_blank', 'noopener,noreferrer')
  else Linking.openURL(url).catch(() => {})
}

// Sentence links, so WCAG 2.5.8's inline exemption applies: no touchPad, which would overlap the
// neighbouring words. e2e/touch-targets.spec.ts would need an exemption if /register with terms
// is ever scanned.
function ExternalLink({ url, children }: { url: string; children: ReactNode }) {
  const { accent } = useTheme()
  const press = linkProps(url, () => openOutside(url))
  return (
    <Text
      {...press}
      accessibilityRole="link"
      onPress={(e) => {
        // The sentence beside the box toggles it; a link must only open its page.
        ;(e as { stopPropagation?: () => void })?.stopPropagation?.()
        press.onPress(e)
      }}
      {...WEB_LINK_ATTRS}
      style={{ color: accent, textDecorationLine: 'underline', fontFamily: 'PlusJakartaSans_800ExtraBold' }}
    >
      {children}
    </Text>
  )
}

/** The agreement a server asks for at sign-up, with its own two documents. */
export function ConsentBox({ terms, checked, onChange }: { terms: { terms: string; privacy: string }; checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useTranslation()
  const parts = t('auth.register.consent', { terms: `${MARK}terms${MARK}`, privacy: `${MARK}privacy${MARK}` }).split(MARK)
  const plain = t('auth.register.consent', { terms: t('auth.register.termsLink'), privacy: t('auth.register.privacyLink') })
  return (
    <Checkbox checked={checked} onChange={onChange} accessibilityLabel={plain}>
      {parts.map((part, i) =>
        i % 2 === 0 ? part
          : part === 'terms' ? <ExternalLink key={i} url={terms.terms}>{t('auth.register.termsLink')}</ExternalLink>
            : <ExternalLink key={i} url={terms.privacy}>{t('auth.register.privacyLink')}</ExternalLink>,
      )}
    </Checkbox>
  )
}
