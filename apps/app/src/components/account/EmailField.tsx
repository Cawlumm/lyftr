import { Platform } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { FormField } from '../ui'

export function EmailField({ value, onChangeText, error }: { value: string; onChangeText: (typed: string) => void; error?: string | null }) {
  const { t } = useTranslation()
  return (
    <FormField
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
