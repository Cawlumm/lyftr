import type { Ref } from 'react'
import { Platform, type TextInputInstance } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { FormField } from '../ui'

export function EmailField({ value, onChangeText, error, ref }: { value: string; onChangeText: (typed: string) => void; error?: string | null; ref?: Ref<TextInputInstance> }) {
  const { t } = useTranslation()
  return (
    <FormField
      ref={ref}
      id="account-email"
      label={t('auth.field.email')}
      value={value}
      onChangeText={onChangeText}
      error={error}
      required
      autoCapitalize="none"
      autoCorrect={false}
      keyboardType="email-address"
      // The password managers of both phones file a sign-in under its user name.
      textContentType="username"
      autoComplete={Platform.OS === 'web' ? 'email' : 'username'}
      placeholder={t('auth.field.emailPlaceholder')}
    />
  )
}
