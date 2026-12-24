import { Linking, Pressable } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AppText, interactive, TOUCH_MIN } from '../ui'
import { linkProps } from '../ui/link'
import { OFF_TERMS_URL } from '../settings/credits'

// The credit Open Food Facts photos are shown under, with its link. `shown` off keeps its room, for
// a photo that has not come.
export function PhotoCredit({ many, shown = true, data }: { many?: boolean; shown?: boolean; /** On the phone, under what was searched. */ data?: boolean }) {
  const { t } = useTranslation()
  return (
    <Pressable
      {...linkProps(OFF_TERMS_URL, () => { Linking.openURL(OFF_TERMS_URL).catch(() => {}) })}
      disabled={!shown}
      aria-hidden={!shown}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
      // In px on the phone's own line: min-h-11 is 38 there.
      style={{ opacity: shown ? 1 : 0, ...(data && { minHeight: TOUCH_MIN }) }}
      className={`min-h-11 items-center justify-center rounded-lg px-4 active:opacity-60 ${interactive('hover:opacity-70')}`}
    >
      <AppText variant="caption" className="text-center text-[13px] underline">{t(data ? 'food.phone.credit' : many ? 'food.photo.credits' : 'food.photo.credit')}</AppText>
    </Pressable>
  )
}
