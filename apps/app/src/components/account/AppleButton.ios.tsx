import * as Apple from 'expo-apple-authentication'
import { useTheme } from '../../theme/useTheme'
import type { AppleButtonProps } from './AppleButton'

export type { AppleButtonProps }

// The system draws it, with its words in the phone's language.
export function AppleButton({ height, onPress }: AppleButtonProps) {
  const { isDark } = useTheme()
  return (
    <Apple.AppleAuthenticationButton
      buttonType={Apple.AppleAuthenticationButtonType.CONTINUE}
      buttonStyle={isDark ? Apple.AppleAuthenticationButtonStyle.WHITE : Apple.AppleAuthenticationButtonStyle.BLACK}
      cornerRadius={height / 2}
      style={{ height, width: '100%' }}
      onPress={onPress}
    />
  )
}
