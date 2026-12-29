import type { ReactNode, Ref } from 'react'
import { useState } from 'react'
import { Platform, Pressable, View, type TextInputInstance } from 'react-native'
import { Check, Eye, EyeOff, X } from './icons'
import { useTranslation, type RuleState } from '@lyftr/shared'
import { semanticInk } from '../../theme/theme'
import { useTheme } from '../../theme/useTheme'
import { Field } from './Field'
import { PRESS, touchTarget } from './interaction'
import { AppText } from './Typography'

// One rule, shown while typing. Mirrors web's `Rule` in web/src/components/ui/PasswordField —
// same three states, same colours, and the state itself comes from the shared
// newPasswordRules so the two apps cannot disagree about what passes.
export function PasswordRule({ state, children }: { state: RuleState; children: ReactNode }) {
  const { colors, isDark } = useTheme()
  const ink = semanticInk[isDark ? 'dark' : 'light']
  const color = state === 'ok' ? ink.success : state === 'bad' ? ink.error : colors.txMuted

  return (
    <View className="flex-row items-center gap-1.5">
      {state === 'ok' ? <Check size={12} color={color} strokeWidth={2.6} />
        : state === 'bad' ? <X size={12} color={color} strokeWidth={2.6} />
        : <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: color, opacity: 0.4 }} />}
      <AppText variant="caption" className="flex-1" style={{ color }}>{children}</AppText>
    </View>
  )
}

interface Props {
  label: string
  value: string
  onChangeText: (value: string) => void
  /**
   * `password` for the existing one, `newPassword` to let the keychain offer to save.
   * Drives both platform hints — textContentType on iOS, autoComplete on Android.
   */
  textContentType: 'password' | 'newPassword'
  /** DOM id on web (native ignores it); the e2e specs and password managers key off it. */
  id?: string
  error?: string | null
  ref?: Ref<TextInputInstance>
  /** Rule rows rendered under the field. */
  children?: ReactNode
}

// react-native-web writes autoComplete to the DOM as is, and "password" is not an HTML token
// (axe autocomplete-valid); the browser's are current-password and new-password.
// https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill-field
const AUTOCOMPLETE = {
  native: { password: 'password', newPassword: 'password-new' },
  web: { password: 'current-password', newPassword: 'new-password' },
} as const

// The reveal toggle the auth screens already have (see IconInput's `password` prop in
// src/components/authui.tsx), for the screens built on `Field` instead. Change password
// asks for three in a row with no way to check what went in, which is the case that
// needs it most — and without it a typo and a forgotten password are indistinguishable.
//
// No Caps Lock warning here, unlike web: a soft keyboard shows its own shift state, and
// React Native surfaces no modifier state to read anyway.
export function PasswordField({ id, label, value, onChangeText, textContentType, error, ref, children }: Props) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [visible, setVisible] = useState(false)
  const eye = touchTarget(18, 18)

  return (
    <View className="gap-1.5">
      <Field
        ref={ref}
        label={label}
        value={value}
        onChangeText={onChangeText}
        error={error}
        secureTextEntry={!visible}
        // A password is never optional where one is asked for.
        required
        id={id}
        autoCapitalize="none"
        autoCorrect={false}
        textContentType={textContentType}
        // textContentType is iOS-only, and Android is what this app actually ships to.
        // autoComplete is React Native's unified hint — without it the Android password
        // manager gets no signal and neither offers to save the new password nor fills
        // the current one, which web has had all along via its own autoComplete.
        autoComplete={AUTOCOMPLETE[Platform.OS === 'web' ? 'web' : 'native'][textContentType]}
        rightSlot={
          <Pressable
            onPress={() => setVisible((v) => !v)}
            className={`${eye.outer} ${PRESS.control}`}
            // Field leaves 8 px before its slot; the pad reaches 13 px, so trim the left margin
            // to keep the hit box off the input (e2e/touch-targets: no overlapping hit areas).
            style={{ ...eye.style, marginLeft: -(eye.style.paddingHorizontal - 8) }}
            accessibilityRole="button"
            accessibilityLabel={t(visible ? 'common.password.hide' : 'common.password.show', { label: label.toLowerCase() })}
          >
            <View className={eye.inner}>
              {visible
                ? <EyeOff size={18} color={colors.txMuted} strokeWidth={2} />
                : <Eye size={18} color={colors.txMuted} strokeWidth={2} />}
            </View>
          </Pressable>
        }
      />
      {children}
    </View>
  )
}
