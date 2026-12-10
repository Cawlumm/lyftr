import { View } from 'react-native'
import { AlertCircle, Cloud, CloudOff } from './icons'
import { useTheme } from '../../theme/useTheme'
import { semanticInk } from '../../theme/theme'

export type UploadStatusKind = 'pending' | 'rejected' | 'elsewhere'

// What a row that is only on this phone says about itself. `label` is what assistive tech reads
// (on the row's own button); `onPress` opens its actions.
export interface UploadStatus { kind: UploadStatusKind; label: string; onPress: () => void }

// Icon only, one shape per state so they read apart without colour: a crossed cloud waits to
// upload, an alert mark was refused, a plain cloud waits for another server.
export function UploadStatusIcon({ kind, testIdPrefix = 'workout' }: { kind: UploadStatusKind; testIdPrefix?: string }) {
  const { colors, isDark } = useTheme()
  const Glyph = kind === 'rejected' ? AlertCircle : kind === 'elsewhere' ? Cloud : CloudOff
  return (
    <View testID={`${testIdPrefix}-status-${kind}`} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Glyph size={15} color={kind === 'rejected' ? semanticInk[isDark ? 'dark' : 'light'].error : colors.txMuted} />
    </View>
  )
}
