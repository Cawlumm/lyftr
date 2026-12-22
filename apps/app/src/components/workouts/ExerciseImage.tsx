import { useState, type ReactNode } from 'react'
import { Image, View } from 'react-native'
import { exerciseThumbUrl } from '@lyftr/shared'
import { Dumbbell } from '../ui/icons'
import type { LucideIcon } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { useImageRetry } from '../../hooks/useImageRetry'
import { useServerStore } from '../../lib/lyftr'
import { useExercisePhoto } from '../../hooks/useExercisePhoto'
import { MOTION_SKY } from '../ui/objects/hues'

type Size = 'row' | 'tile' | 'hero'

interface Props {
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

/** Asks for pictures ahead of the screen that shows them. One that does not come loads there, or falls back. */
export function warmExerciseImages(urls: readonly (string | undefined)[], serverUrl: string) {
  for (const url of urls) {
    const src = exerciseThumbUrl(url, serverUrl) ?? url
    if (src) void Promise.resolve(Image.prefetch(src)).catch(() => undefined)
  }
}

const BOX: Record<Size, { box: string; icon: number }> = {
  row: { box: 'w-11 h-11', icon: 20 },
  tile: { box: 'w-[48px] h-[48px]', icon: 22 },
  hero: { box: 'w-14 h-14', icon: 24 },
}

// Exercise thumbnail with the web's onError fallback: missing/broken image_url →
// brand-tinted Dumbbell chip. The web hides the <img> element on error; RN Images
// can't be restyled after failing, so we swap components via state instead.
// An oedb image is drawn from the server's 192px thumbnail (exerciseThumbUrl). If that fails
// once - a server older than the app has no such route - every row falls back to the original
// for good, and the original gets useImageRetry's usual single retry.
export function ExerciseImage({ url, size = 'row', fallbackIcon: Fallback = Dumbbell, fallback, photo, sky }: Props) {
  const { isDark } = useTheme()
  // Icon color is an SVG prop (documented className exception) — accent keeps the
  // cyan legible on both themes.
  const { accent } = useTheme()
  const serverUrl = useServerStore((st) => st.serverUrl)
  const thumb = exerciseThumbUrl(url, serverUrl)
  const [, setBroken] = useState(0)
  const src = thumb && !brokenThumbs.has(thumb) ? thumb : url
  const { failed, key, onError } = useImageRetry(src)
  // The 192px thumbnail is plenty for the 44/56px box. Until it arrives, or if it never does,
  // the icon chip stands in.
  const own = useExercisePhoto(photo?.exerciseId ?? 0, 'thumb', photo?.photoId)

  const s = BOX[size]
  const chip = fallback ?? (
    <View className={`${s.box} rounded-xl bg-brand-500/10 border border-brand-500/20 items-center justify-center`}>
      <Fallback size={s.icon} color={accent} strokeWidth={2} />
    </View>
  )
  // The photo gives only its light and dark to the sky behind it (ExerciseMotion does the same).
  const tinted = (picture: ReactNode) => (sky && MOTION_SKY.tint ? (
    <View className={`${s.box} overflow-hidden rounded-xl`} style={{ isolation: 'isolate', backgroundColor: MOTION_SKY[isDark ? 'dark' : 'light'].sky[isDark ? 0 : 1] }}>
      <View style={{ mixBlendMode: 'luminosity' }}>{picture}</View>
      <View pointerEvents="none" className="absolute inset-0" style={{ backgroundColor: MOTION_SKY[isDark ? 'dark' : 'light'].gloss }} />
    </View>
  ) : picture)
  const over = (picture: ReactNode) => (fallback ? <View className={s.box}>{fallback}<View className="absolute inset-0">{tinted(picture)}</View></View> : tinted(picture))
  const ground = fallback ? '' : 'bg-surface-muted'
  if (photo?.photoId) {
    if (own.uri) {
      return over(<Image source={{ uri: own.uri }} resizeMode="cover" className={`${s.box} rounded-xl ${ground}`} />)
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
