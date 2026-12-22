import type { ReactNode } from 'react'
import { View } from 'react-native'
import { Screen } from './Screen'
import { PageHeader } from './PageHeader'
import { Skeleton, SkeletonList, SkeletonStatRow } from './Skeleton'
import { useCardGrid } from './useCardGrid'

interface Props {
  /** Real page title — the header is a live control, not a placeholder. */
  title?: string
  /** A header of the page's own, in place of the title row. */
  header?: ReactNode
  subtitle?: string
  /** Real header action (e.g. the New/Log IconButton) — live immediately. */
  action?: ReactNode
  /** Number of summary stat placeholder cards (Workouts = 3, Programs = 2). */
  statCount?: number
  /** Show a search-bar placeholder under the stats. */
  search?: boolean
  /** Real content that must not wait for the load (Workouts: workouts queued on the phone). */
  above?: ReactNode
  /** Docked over the screen, like a toast. */
  overlay?: ReactNode
  /** Placeholder card rows. */
  rows?: number
}

// Generic initial-load skeleton for the app's list screens (Workouts, Programs, …):
// the REAL PageHeader + action render immediately (live controls), and only the
// data-shaped regions — stat row, search bar, card list — are placeholders, laid out
// 1:1 with the real screen so content fills in rather than popping after a blank
// spinner. Per-screen skeletons are thin wrappers that pass their own title/stats.
export function ListScreenSkeleton({ header, title, subtitle, action, statCount = 3, search = true, rows = 6, above, overlay }: Props) {
  // The same column and search width as the loaded list on a wide screen, so it does not jump.
  const { wide } = useCardGrid({ lg: 2 })
  return (
    <Screen maxWidth={wide ? 'wide' : undefined}>
      {/* Clipped to the screen so an overlay docks at the viewport's bottom, not the placeholders'. */}
      <View className="flex-1 overflow-hidden">
      <View className="gap-5 py-4">
        {header ?? <PageHeader title={title} subtitle={subtitle} action={action} />}
        {above}
        {statCount > 0 ? <SkeletonStatRow count={statCount} /> : null}
        {search ? <Skeleton height={52} radius={26} /> : null}
      </View>
      <SkeletonList count={rows} />
      </View>
      {overlay}
    </Screen>
  )
}
