import { Pressable, useWindowDimensions, View } from 'react-native'
import { countedRoutines, useTranslation } from '@lyftr/shared'
import { AppText, interactive, linkProps } from '../ui'
import { ChevronRight } from '../ui/icons'
import { useSentLimits } from '../../shop'
import { openPro, proHref, useFree, type ProFrom } from '../../shop/free'
import { useTheme } from '../../theme/useTheme'

const PROGRAMS: ProFrom = 'limit'
const EXERCISES: ProFrom = 'exercises'

/** How many of the free ones are taken, said before the limit is met; a tap opens the Pro page. */
function FreeCount({ title, hint, used, limit, from, className = '' }: { title: string; hint: string; used: number; limit: number; from: ProFrom; className?: string }) {
  const { colors } = useTheme()
  const narrow = useWindowDimensions().width < 360
  return (
    <Pressable
      {...linkProps(proHref(from), () => openPro(from))}
      accessibilityLabel={`${title}. ${hint}`}
      className={`min-h-[60px] flex-row items-center gap-3 rounded-2xl bg-surface-muted px-4 py-2 active:opacity-60 ${interactive('hover:opacity-80')} ${className}`}
    >
      <View className="min-w-0 flex-1">
        <AppText variant="bodySemibold">{title}</AppText>
        <AppText variant="caption">{hint}</AppText>
      </View>
      {/* More than these do not fit beside the words, which say it too. */}
      {limit > (narrow ? 4 : 10) ? null : <View className="flex-row gap-1" aria-hidden>
        {Array.from({ length: limit }, (_, i) => (
          <View key={i} className={`h-2.5 w-2.5 rounded-full ${i < used ? 'bg-brand-500' : 'border-[1.5px] border-tx-muted'}`} />
        ))}
      </View>}
      <ChevronRight size={17} color={colors.txMuted} />
    </Pressable>
  )
}

// Both say nothing where no limit holds: Pro, a server of one's own, no shop, no answer from the store yet.

export function FreeRoutines({ routines, onceBegun = false, className }: {
  /** The live routines; null while they are read. */
  routines: readonly { starter?: boolean }[] | null
  /** Only once there is a routine that counts. */
  onceBegun?: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const limit = useSentLimits().programs
  const used = routines && countedRoutines(routines)
  const left = useFree().left('programs', used)
  if (left === null || !limit || !routines || used === null || (onceBegun && !used)) return null
  return (
    <FreeCount
      from={PROGRAMS} used={used} limit={limit} className={className}
      title={left ? t('pro.free.programs', { used, count: limit }) : t('pro.free.programsFull', { count: limit })}
      hint={t(left && used < routines.length ? 'pro.free.starter' : 'pro.free.more')}
    />
  )
}

/** `used`: the person's own exercises. Nothing before the first. */
export function FreeExercises({ used, className }: { used: number; className?: string }) {
  const { t } = useTranslation()
  const limit = useSentLimits().exercises
  const left = useFree().left('exercises', used)
  if (left === null || !limit || !used) return null
  return (
    <FreeCount
      from={EXERCISES} used={used} limit={limit} className={className}
      title={left ? t('pro.free.exercises', { used, count: limit }) : t('pro.free.exercisesFull', { count: limit })}
      hint={t('pro.free.more')}
    />
  )
}
