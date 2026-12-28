import { Children, type ReactNode } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { useTheme } from '../../theme/useTheme'
import { Choice, ChoiceArt, ChoiceMark, type ChoiceProps } from './choice'
import { COMPACT_MAX_FONT_SCALE } from './interaction'
import { AppText } from './Typography'

const GAP = 12
const clamp = (low: number, n: number, high: number) => Math.round(Math.max(low, Math.min(n, high)))

// The words of a tile take this much at least, so names line up across a row.
const WORDS = { regular: 80, compact: 78 } as const

/** The size of four tiles, two by two, in `room` px: as tall as fits, never less than the first number. */
export function tileSize(room: number, compact: boolean): { height: number; art: number } {
  const height = clamp(compact ? 140 : 176, (room - GAP) / 2, 276)
  return { height, art: clamp(56, height - (compact ? 90 : 108), 144) }
}

// An option as a picture with its name under it. `height` is a minimum: large text grows the tile. What moves on
// at a tap shows no empty circle to fill in first.
export function ChoiceTile({ height, art, compact = false, object, ...choice }: ChoiceProps & { height: number; /** Its picture's size. */ art: number; compact?: boolean; object: ReactNode }) {
  const { colors } = useTheme()
  const words = WORDS[compact ? 'compact' : 'regular']
  return (
    <Choice {...choice} radius={24} minHeight={height} fill="down">
      <View className="items-center justify-end" style={{ height: height - words, paddingBottom: 2 }}>
        <ChoiceArt size={art}>{object}</ChoiceArt>
      </View>
      <View style={{ minHeight: words, paddingTop: compact ? 4 : 6, paddingHorizontal: compact ? 12 : 14, paddingBottom: compact ? 12 : 14 }}>
        <AppText variant="heading" style={{ fontSize: compact ? 17 : 19, lineHeight: compact ? 20 : 23, letterSpacing: -0.3 }}>{choice.label}</AppText>
        {choice.detail ? <AppText variant="caption" className={`mt-[3px] text-[13px] ${compact ? 'leading-[16px]' : 'leading-[17px]'}`} style={choice.selected ? { color: colors.txPrimary } : undefined}>{choice.detail}</AppText> : null}
      </View>
      <ChoiceMark inset={compact ? 8 : 12} quiet />
    </Choice>
  )
}

export const SMALL_ART = 56
// One of many that may be picked together: a small picture and a name. Nothing marks it until it is.
export function SmallChoiceTile({ compact = false, object, ...choice }: ChoiceProps & { compact?: boolean; /** Its picture, SMALL_ART square. */ object: ReactNode }) {
  // "Bodyweight" is one word, and the longest that has to fit beside the picture. Large text goes under
  // the picture instead, and stops growing before the word breaks.
  const { width, fontScale } = useWindowDimensions()
  const stacked = compact || fontScale > 1.15
  return (
    <Choice {...choice} radius={20} minHeight={stacked ? 96 : 80} fill="right" plain>
      <View className={`grow items-center ${stacked ? 'justify-center gap-0.5 px-2 py-2' : 'flex-row gap-1 px-1 py-2'}`}>
        <ChoiceArt size={SMALL_ART} floor={false}>{object}</ChoiceArt>
        <AppText variant="heading" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className={stacked ? 'text-center' : 'flex-1'} style={{ fontSize: stacked || width < 390 ? 14 : 15, lineHeight: stacked ? 17 : 18, letterSpacing: -0.3 }} numberOfLines={2}>{choice.label}</AppText>
      </View>
      <ChoiceMark size={20} inset={8} quiet />
    </Choice>
  )
}

/** Tiles two to a row, in reading order; both of a row are as tall as the taller. */
export function TileGrid({ children }: { children: ReactNode }) {
  const tiles = Children.toArray(children)
  const rows = Array.from({ length: Math.ceil(tiles.length / 2) }, (_, i) => tiles.slice(i * 2, i * 2 + 2))
  return (
    <>
      {rows.map((row, i) => (
        <View key={i} className="flex-row" style={{ gap: GAP }}>
          {row.map((tile, n) => <View key={n} style={{ flex: 1, minWidth: 0 }}>{tile}</View>)}
          {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
        </View>
      ))}
    </>
  )
}
