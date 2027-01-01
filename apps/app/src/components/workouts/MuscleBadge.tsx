import { View } from 'react-native'
import { sentenceCase, useTranslation } from '@lyftr/shared'
import { AppText } from '../ui'
import { muscleLabel } from '../../utils/exerciseUtils'

// The one muscle chip, in the soft fill every tag has.
// `border` is the picker badge's outlined variant; `selfStart` stops a column parent stretching it.
export function MuscleBadge({ muscle, wide = false, border = false, selfStart = false, pill = false }: {
  muscle: string
  /** The exercise page's tag row: the same pill as its equipment and category tags. */
  pill?: boolean
  wide?: boolean
  border?: boolean
  selfStart?: boolean
}) {
  // Re-renders on a language switch: the badge names the muscle from the catalog.
  useTranslation()
  return (
    <View
      className={`rounded-full bg-surface-muted ${pill ? 'px-3 py-1' : `py-0.5 ${wide ? 'px-2.5' : 'px-2'}`} ${selfStart ? 'self-start' : ''} ${border ? 'border border-surface-border' : ''}`}
    >
      <AppText variant="caption" color="primary" className="font-sans-semibold text-[13px]">
        {sentenceCase(muscleLabel(muscle))}
      </AppText>
    </View>
  )
}
