import { View } from 'react-native'

export function ProgressBar({ pct, color, opacity = 1, className = '' }: { pct: number; color: string; opacity?: number; className?: string }) {
  const p = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0
  return (
    <View className={`h-1.5 overflow-hidden rounded-full bg-surface-muted ${className}`}>
      <View style={{ width: `${p}%`, height: '100%', borderRadius: 999, backgroundColor: color, opacity }} />
    </View>
  )
}
