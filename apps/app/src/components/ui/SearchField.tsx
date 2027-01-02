import type { ReactNode, Ref } from 'react'
import { ActivityIndicator, Pressable, View, type TextInputInstance, type TextInputProps } from 'react-native'
import { Search, X } from './icons'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { Field } from './Field'

interface Props extends Omit<TextInputProps, 'value' | 'onChangeText'> {
  value: string
  onChangeText: (text: string) => void
  /** Show a trailing spinner (e.g. while a debounced query is fetching). When set, it
      takes the trailing slot; otherwise a clear (×) button shows once there's text. */
  loading?: boolean
  placeholder?: string
  /** A control of the list's own at the right end of the field (its filters). */
  trailing?: ReactNode
  ref?: Ref<TextInputInstance>
}

// What the clear button's 44 box has beyond its 18 cross, on each side: taken back, so the cross
// stands where it did.
const SPARE = 13

// The app's standard search input: a Field with a leading search icon and a trailing
// slot that is a spinner while `loading`, a clear (×) button when there's text, or
// empty. Reusable across every searchable list (Workouts, Exercises, Food, …) so the
// search affordance — icon, clear, loading — is identical everywhere.
export function SearchField({ value, onChangeText, loading = false, placeholder, trailing, ...rest }: Props) {
  const { t } = useTranslation()
  const { accent, colors } = useTheme()
  return (
    <Field
      round
      leftIcon={Search}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder ?? t('common.search')}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
      rightSlot={
        <View className="flex-row items-center gap-1" style={value.length > 0 && !loading ? { marginLeft: -SPARE, marginRight: trailing ? 0 : -SPARE } : undefined}>
        {loading ? (
          <ActivityIndicator size="small" color={accent} />
        ) : value.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.clearSearch')}
            onPress={() => onChangeText('')}
            className="h-[44px] w-[44px] items-center justify-center active:opacity-60"
          >
            <X size={18} color={colors.txMuted} />
          </Pressable>
        ) : null}
        {trailing}
        </View>
      }
      {...rest}
    />
  )
}
