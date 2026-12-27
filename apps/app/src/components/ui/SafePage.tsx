import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// A page inside the safe area that is in its place from its first frame. SafeAreaView measures
// itself natively after it is laid out, so a page that arrives over another starts under the status
// bar and jumps down a few frames later.
export function SafePage({ className = '', children }: { className?: string; children: ReactNode }) {
  const { top, bottom } = useSafeAreaInsets()
  return <View className={`flex-1 ${className}`} style={{ paddingTop: top, paddingBottom: bottom }}>{children}</View>
}
