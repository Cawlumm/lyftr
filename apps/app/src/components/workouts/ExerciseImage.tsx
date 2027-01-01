import { useState, type ReactNode } from 'react'
import { Image, View, type StyleProp, type ViewStyle } from 'react-native'
import { PHONE_OWNER, exerciseThumbUrl } from '@lyftr/shared'
import { Dumbbell } from '../ui/icons'
import type { LucideIcon } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { useImageRetry } from '../../hooks/useImageRetry'
import { useServerStore } from '../../lib/lyftr'
import { useExercisePhoto } from '../../hooks/useExercisePhoto'
import { MOTION_SKY } from '../ui/objects/hues'
import { BodyCloseUp, FigureStill } from '../figures/ExerciseFigure'
import { cataloguePhoto, showsCataloguePhotos } from './cataloguePhoto'
import { EquipmentTile } from './EquipmentTile'
import { useFigure, useFigureGround, type Shown } from '../figures/useFigure'

type Size = 'row' | 'tile' | 'hero'

/** What a list shows for a catalogue exercise with no figure: the body, or what it is done with. */
export const LIST_STAND_IN = 'body' as 'body' | 'object'

interface Props {
  /** Whose picture it is: a catalogue exercise shows its drawn picture, in place of `url`. */
  exercise?: Shown
  /** The catalogue's photo. Only the web draws it. */
  url?: string
  /** 'row' = 44px (web w-11, list/exercise rows) · 'tile' = 48px (the plan at the end of onboarding) · 'hero' = 56px (web w-14, detail header). */
  size?: Size
  /** Glyph shown when there's no image (web uses BookOpen for programs, Dumbbell for exercises). */
  fallbackIcon?: LucideIcon
  /** Drawn in place of the glyph chip, and seen through the picture's box until it has loaded. */
  fallback?: ReactNode
  /** A custom exercise's own picture. With a photoId it replaces `url`; without one nothing changes. */
  photo?: { exerciseId: number; photoId?: string }
  /** In the sky's colours, as the movement on the exercise's page is. */
  sky?: boolean
}

// Thumbnail URLs that already failed, for the life of the app: a server without the thumbs route
// fails every one, and remembering per row would retry it each time a row scrolls back in.
const brokenThumbs = new Set<string>()
export function forgetBrokenThumbs() {
  brokenThumbs.clear()
}

// The phone is no web address: nothing is asked of it, and a picture's path on a server leads nowhere.
function sources(url: string | undefined, serverUrl: string): { url: string | undefined; thumb: string | undefined } {
  if (serverUrl !== PHONE_OWNER.server_url) return { url, thumb: exerciseThumbUrl(url, serverUrl) }
  return { url: url && /^(https?|file|data|content):/i.test(url) ? url : undefined, thumb: undefined }
}

const BOX: Record<Size, { box: string; icon: number; side: number }> = {
  row: { box: 'w-11 h-11', icon: 20, side: 44 },
  tile: { box: 'w-[48px] h-[48px]', icon: 22, side: 48 },
  hero: { box: 'w-14 h-14', icon: 24, side: 56 },
}

/** A picture in the sky's colours: it gives only its light and dark to the sky behind it, as the
 *  movement on the exercise's page does (ExerciseMotion). As it is where blending is not there. */
export function Tinted({ className, style, children }: { className?: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const { isDark } = useTheme()
  if (!MOTION_SKY.tint) return <>{children}</>
  const look = MOTION_SKY[isDark ? 'dark' : 'light']
  return (
    <View testID="sky-picture" className={`overflow-hidden ${className ?? ''}`} style={[{ isolation: 'isolate', backgroundColor: look.sky[isDark ? 0 : 1] }, style]}>
      <View style={{ mixBlendMode: 'luminosity' }}>{children}</View>
      <View pointerEvents="none" className="absolute inset-0" style={{ backgroundColor: look.gloss }} />
    </View>
  )
}

// Exercise thumbnail with the web's onError fallback: missing/broken image_url →
// brand-tinted Dumbbell chip. The web hides the <img> element on error; RN Images
// can't be restyled after failing, so we swap components via state instead.
// An oedb image is drawn from the server's 192px thumbnail (exerciseThumbUrl). If that fails
// once - a server older than the app has no such route - every row falls back to the original
// for good, and the original gets useImageRetry's usual single retry.
export function ExerciseImage({ exercise, url, size = 'row', fallbackIcon: Fallback = Dumbbell, fallback, photo, sky }: Props) {
  // Icon color is an SVG prop (documented className exception) — accent keeps the
  // cyan legible on both themes.
  const { accent } = useTheme()
  const serverUrl = useServerStore((st) => st.serverUrl)
  const { url: original, thumb } = sources(cataloguePhoto(url), serverUrl)
  const [, setBroken] = useState(0)
  const src = thumb && !brokenThumbs.has(thumb) ? thumb : original
  const { failed, key, onError } = useImageRetry(src)
  // The 192px thumbnail is plenty for the 44/56px box. Until it arrives, or if it never does,
  // the icon chip stands in.
  const own = useExercisePhoto(photo?.exerciseId ?? 0, 'thumb', photo?.photoId)

  const s = BOX[size]
  const { figure, onFigureError, figureWaits, body } = useFigure(exercise)
  const figureGround = useFigureGround()
  if (body && LIST_STAND_IN === 'object') return <EquipmentTile exercise={exercise} size={s.side} />
  if (figure || figureWaits || body) {
    return (
      <View className={`${s.box} items-center justify-center overflow-hidden rounded-xl`} style={{ backgroundColor: figureGround }}>
        {figure ? <FigureStill name={figure} size={s.side - 4} onError={onFigureError} /> : body ? <BodyCloseUp exercise={exercise!} width={s.side} height={s.side} /> : null}
      </View>
    )
  }
  if (!fallback && !showsCataloguePhotos() && exercise && !exercise.is_custom) return <EquipmentTile exercise={exercise} size={s.side} />
  const chip = fallback ?? (
    <View className={`${s.box} rounded-xl bg-brand-500/10 border border-brand-500/20 items-center justify-center`}>
      <Fallback size={s.icon} color={accent} strokeWidth={2} />
    </View>
  )
  const tinted = (picture: ReactNode) => (sky ? <Tinted className={`${s.box} rounded-xl`}>{picture}</Tinted> : picture)
  const over = (picture: ReactNode) => (fallback ? <View className={s.box}>{fallback}<View className="absolute inset-0">{tinted(picture)}</View></View> : tinted(picture))
  const ground = fallback ? '' : 'bg-surface-muted'
  if (photo?.photoId) {
    if (own.uri) {
      // A person's own photo keeps its colours.
      const picture = <Image testID="own-photo" source={{ uri: own.uri }} resizeMode="cover" className={`${s.box} rounded-xl ${ground}`} />
      return fallback ? <View className={s.box}>{fallback}<View className="absolute inset-0">{picture}</View></View> : picture
    }
    return chip
  }
  if (!src || failed) return chip
  return over(
    <Image
      key={key}
      source={{ uri: src }}
      onError={src === thumb ? () => { brokenThumbs.add(thumb); setBroken((n) => n + 1) } : onError}
      resizeMode="cover"
      // Android decodes an image at its full size unless told otherwise: an original (750x500, or
      // more) per 44px row kept hundreds of MB of bitmaps alive over a long scroll. iOS sizes it already.
      resizeMethod="resize"
      className={`${s.box} rounded-xl ${ground}`}
    />,
  )
}
