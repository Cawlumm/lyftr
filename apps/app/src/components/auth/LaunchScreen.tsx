import { Image, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { SKY } from '../ui/objects/hues'

/** The mark's side in points, as `imageWidth` in app.json. */
const MARK = 112

// While the app opens: the mark of the app icon on one plain colour, the top of Home's sky. In the
// dark only its bar, since the icon's navy square is lost there. On a phone it is the native splash drawn
// once more (app.json: same colour, picture and size), so when that one goes first nobody sees it.
export function LaunchScreen() {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('common.loading')} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: SKY[isDark ? 'dark' : 'light'][0] }}>
      <Image source={isDark ? require('../../../assets/splash-mark-dark.png') : require('../../../assets/splash-mark.png')} fadeDuration={0} style={{ width: MARK, height: MARK }} />
    </View>
  )
}
