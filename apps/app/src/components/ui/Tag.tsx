import { View } from 'react-native'
import { AppText } from './Typography'

// A small pill for a short fact about a row ("Exact", "Similar name"). Not interactive.
// 'danger' is for a state that needs the person's attention.
export function Tag({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'danger' }) {
  return (
    <View className={`self-start rounded-full px-2 py-0.5 ${tone === 'danger' ? 'bg-error-500/10' : 'bg-surface-muted'}`}>
      <AppText variant="caption" color={tone === 'danger' ? 'error' : 'secondary'} className="font-sans-bold text-[11px]" numberOfLines={1}>{label}</AppText>
    </View>
  )
}
