import { View } from 'react-native'
import { AppText } from './Typography'

// A small neutral pill for a short fact about a row ("Exact", "Similar name"). Not interactive.
export function Tag({ label }: { label: string }) {
  return (
    <View className="self-start rounded-full bg-surface-muted px-2 py-0.5">
      <AppText variant="caption" color="secondary" className="font-sans-bold text-[11px]" numberOfLines={1}>{label}</AppText>
    </View>
  )
}
