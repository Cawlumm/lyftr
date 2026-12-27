import { useTranslation } from '@lyftr/shared'
import { ChoiceGroup } from '../ui/choice'
import { ChoiceTile, TileGrid, tileSize } from '../ui/ChoiceTile'
import { Arrive } from '../ui/Arrive'
import type { PartIndex } from '../ui/lyftrBar/shape'
import { FlyingObject } from './FlyingObject'
import type { ChoiceOption } from './options'
import { useCompact } from './stage'

interface Props<T extends string> {
  /** Names the group for a screen reader. */
  label: string
  /** The question's own word, in its test ids and in the names its pictures fly under. */
  name: string
  /** The place on the bar the pick takes. */
  part: PartIndex
  options: readonly ChoiceOption<T>[]
  value: T | null
  onChange: (value: T) => void
  /** Height there is for them (useRoom). */
  room: number
}

// One of four, as pictures: a question's answers two by two, as large as the page lets them be.
export function PictureChoices<T extends string>({ label, name, part, options, value, onChange, room }: Props<T>) {
  const { t } = useTranslation()
  const compact = useCompact()
  const { height, art } = tileSize(room, compact)
  return (
    <ChoiceGroup label={label}>
      <TileGrid>
        {options.map((o, i) => (
          <Arrive key={o.value} at={i + 1} fill>
            <ChoiceTile
              testID={`${name}-${o.value}`}
              height={height}
              art={art}
              compact={compact}
              label={t(o.labelKey)}
              detail={t(o.detailKey)}
              selected={value === o.value}
              onPress={() => onChange(o.value)}
              object={<FlyingObject id={`${name}:${o.value}`} part={part} objectKey={o.objectKey} size={art} />}
            />
          </Arrive>
        ))}
      </TileGrid>
    </ChoiceGroup>
  )
}
