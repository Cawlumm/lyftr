import { Image, View } from 'react-native'
import { AppText } from '../../ui'
import { Icon } from '../../ui/Icon'
import { Dumbbell } from '../../ui/icons'
import { useImageRetry } from '../../../hooks/useImageRetry'
import { useTheme } from '../../../theme/useTheme'
import { useExercisePhoto } from '../../../hooks/useExercisePhoto'
import { useGroupColors } from './colors'
import { cataloguePhoto, showsCataloguePhotos } from '../cataloguePhoto'
import { EquipmentTile } from '../EquipmentTile'
import { LIST_STAND_IN, Tinted } from '../ExerciseImage'
import { BodyCloseUp, FigureStill } from '../../figures/ExerciseFigure'
import { useFigure, useFigureGround, type Shown } from '../../figures/useFigure'

export interface ExerciseThumbProps {
  /** Whose picture it is: a catalogue exercise shows its drawn picture, in place of `url`. */
  exercise?: Shown
  url?: string
  /** Overlapping top-left tag, e.g. "A1". Omit for none. */
  tag?: string
  /** Colour of the tag and the no-image tile. */
  colorIndex?: number
  /** Square size in px. Default 48. */
  size?: number
  /** A custom exercise's own picture; drawn instead of `url` once it has loaded. */
  photo?: { exerciseId: number; photoId?: string }
}

// The exercise image, or a tinted dumbbell tile when there is none (or it failed to load),
// with the position tag overlapping its corner. Decorative: the row beside it names the exercise.
export function ExerciseThumb({ exercise, url: photoUrl, tag, colorIndex = 0, size = 48, photo }: ExerciseThumbProps) {
  const c = useGroupColors(colorIndex)
  const url = cataloguePhoto(photoUrl)
  const { colors } = useTheme()
  const { failed, key, onError } = useImageRetry(photo?.photoId ? undefined : url)
  const own = useExercisePhoto(photo?.exerciseId ?? 0, 'thumb', photo?.photoId)
  const figureGround = useFigureGround()
  const { figure, onFigureError, figureWaits, body } = useFigure(exercise)
  const gear = !showsCataloguePhotos() && !!exercise && !exercise.is_custom && !figure && !body && !figureWaits
  const box = { width: size, height: size, borderRadius: Math.round(size * 0.29) }
  return (
    <View style={{ width: size, height: size }}>
      {/* The tile is always underneath, so a slow or missing image shows the dumbbell instead of a
          blank square; a loaded image simply paints over it. */}
      <View testID="thumb-fallback" className="items-center justify-center" style={[box, { backgroundColor: c.tint, borderWidth: 1, borderColor: c.border }]}>
        <Icon icon={Dumbbell} size={Math.round(size / 2)} color={c.ink} strokeWidth={1.8} />
      </View>
      {figure || body || gear ? (
        <View className="items-center justify-center overflow-hidden" style={[box, { position: 'absolute', left: 0, top: 0, backgroundColor: figureGround }]}>
          {figure ? <FigureStill name={figure} size={size - 4} onError={onFigureError} />
            : gear || LIST_STAND_IN === 'object' ? <EquipmentTile exercise={exercise} size={size} />
              : <BodyCloseUp exercise={exercise!} width={size} height={size} />}
        </View>
      ) : null}
      {own.uri ? (
        <Image source={{ uri: own.uri }} resizeMode="cover" style={[box, { position: 'absolute', left: 0, top: 0 }]} />
      ) : null}
      {!photo?.photoId && url && !failed && !figure && !body && !figureWaits ? (
        <Tinted style={[box, { position: 'absolute', left: 0, top: 0 }]}>
          <Image key={key} source={{ uri: url }} onError={onError} resizeMode="cover" style={box} />
        </Tinted>
      ) : null}
      {tag ? (
        <View
          className="absolute -left-1.5 -top-1.5 rounded-lg px-1.5 py-0.5"
          style={{ backgroundColor: c.solid, borderWidth: 2, borderColor: colors.raised }}
        >
          <AppText variant="label" color="white" className="text-[11px] tracking-normal">{tag}</AppText>
        </View>
      ) : null}
    </View>
  )
}
