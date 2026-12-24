import { Pressable, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { useSignOut } from '../shell/useSignOut'
import { interactive, PRESS, TOUCH_MIN } from '../ui/interaction'
import { AppText } from '../ui/Typography'

// Over Home on the sample data, where one can also start for real: signing out leaves the sample and
// the first screen is where one begins.
export function SampleLine() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const signOut = useSignOut()
  return (
    <View className="flex-row">
      <Pressable accessibilityRole="button" onPress={signOut.request} style={{ minHeight: TOUCH_MIN, minWidth: TOUCH_MIN }} className={`justify-center rounded-lg ${PRESS.control} ${interactive('hover:opacity-80')}`}>
        <AppText variant="bodySemibold" className="text-sm" style={{ color: colors.teal }}>{t('home.sampleData')}</AppText>
      </Pressable>
      {signOut.sheet}
    </View>
  )
}
