import { ActivityIndicator, Pressable, View } from 'react-native'
import { ChevronRight, Star } from '../ui/icons'
import { useTranslation, type FoodSearchResult } from '@lyftr/shared'
import { AppText, touchTarget } from '../ui'
import { useTheme } from '../../theme/useTheme'
import { FoodThumb } from './FoodImage'
import { MACRO_INK } from './nutritionMeta'

interface Props {
  item: FoodSearchResult
  /** Tap the row → pick this food and go to the detail step. */
  onPress: () => void
  /** Filled star. */
  favorited: boolean
  /** Toggle the star. Every list this row appears in offers favouriting. */
  onToggleFavorite: () => void
  /** Star is mid-request — dimmed and inert so a double tap can't race itself. */
  togglingFavorite?: boolean
  /** The product behind this row is being read in full before the detail opens. */
  loading?: boolean
}

// The search / Recent / Favorites result row.
//
// The star is the whole favourites mechanic: one tap on, one tap off, from wherever the
// food appears. It replaces the ⋮ → ActionSheet → ConfirmSheet this row briefly had,
// which was three interactions to undo something a second tap undoes — and which only
// existed on the Favorites tab, so a food found by search could not be favourited at all
// without logging it first.
//
// No confirmation, deliberately. A favourite is a bookmark, not a record: the row is not
// data being destroyed, and tapping again restores it. This is the common pattern in nutrition trackers.
export function FoodResultRow({
  item, onPress, favorited, onToggleFavorite, togglingFavorite = false, loading = false,
}: Props) {
  const { colors, mode } = useTheme()
  const { t } = useTranslation()
  const ink = MACRO_INK[mode]

  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      className="w-full flex-row items-center gap-3 border-b border-surface-border px-4 py-3.5 active:bg-surface-muted"
    >
      <FoodThumb src={item.image_url} />
      <View className="min-w-0 flex-1">
        <AppText variant="bodySemibold" numberOfLines={1}>{item.name}</AppText>
        {item.brand ? <AppText variant="caption" color="muted" numberOfLines={1} className="mt-0.5">{item.brand}</AppText> : null}
        <View className="mt-1 flex-row flex-wrap items-center gap-x-1.5">
          <AppText variant="caption" color="secondary" style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>{Math.round(item.calories)} kcal</AppText>
          <Dot />
          <AppText variant="caption" style={{ color: ink.protein, fontVariant: ['tabular-nums'] }}>{item.protein.toFixed(0)}g {t('food.macro.proteinInitial')}</AppText>
          <Dot />
          <AppText variant="caption" style={{ color: ink.carbs, fontVariant: ['tabular-nums'] }}>{item.carbs.toFixed(0)}g {t('food.macro.carbsInitial')}</AppText>
          <Dot />
          <AppText variant="caption" style={{ color: ink.fat, fontVariant: ['tabular-nums'] }}>{item.fat.toFixed(0)}g {t('food.macro.fatInitial')}</AppText>
          {item.serving_size ? (<><Dot /><AppText variant="caption" color="muted" style={{ fontSize: 10 }}>{item.serving_size}</AppText></>) : null}
        </View>
      </View>

      <FavoriteStar
        favorited={favorited}
        busy={togglingFavorite}
        name={item.name}
        onPress={onToggleFavorite}
      />
      {loading
        ? <ActivityIndicator size="small" color={colors.txMuted} />
        : <ChevronRight size={16} color={colors.txMuted} />}
    </Pressable>
  )
}

// Shared by the row and the detail screen so the two cannot drift on colour, fill or
// wording — the label is what a screen reader announces, and "Favorite"/"Unfavorite"
// carries the toggle state that the fill conveys visually.
export function FavoriteStar(
  { favorited, busy = false, name, onPress, size = 'sm' }:
  { favorited: boolean; busy?: boolean; name: string; onPress: () => void; size?: 'sm' | 'md' | 'header' },
) {
  const { colors, accent } = useTheme()
  const { t } = useTranslation()
  // Same box, hit area and press feedback as ui/IconButton — written out rather than
  // reusing it because a filled star needs an SVG `fill`, and adding a fill prop to the
  // shared primitive for one toggle is the wrong place to put it.
  // `header` matches the h-9 icon actions every detail screen's header uses (weight,
  // workouts and nutrition [id]), so the star reads as one of that set.
  const box = size === 'sm' ? 'w-8 h-8 rounded-lg' : size === 'header' ? 'h-9 w-9 rounded-lg group-active/hit:bg-surface-muted' : 'w-10 h-10 rounded-xl'
  const px = size === 'sm' ? 32 : size === 'header' ? 36 : 40
  const hit = touchTarget(px, px, { disabled: busy })
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: favorited }}
      accessibilityLabel={t(favorited ? 'food.favorites.remove' : 'food.favorites.add', { name })}
      onPress={onPress}
      disabled={busy}
      style={hit.style}
      className={`active:scale-95 ${busy ? 'opacity-40' : ''} ${hit.outer}`}
    >
      <View className={`items-center justify-center ${box} ${hit.inner}`}>
        <Star
          size={size === 'sm' ? 18 : size === 'header' ? 17 : 22}
          color={favorited ? accent : colors.txMuted}
          fill={favorited ? accent : 'transparent'}
          strokeWidth={2.2}
        />
      </View>
    </Pressable>
  )
}

function Dot() {
  return <AppText variant="caption" color="muted" style={{ fontSize: 10 }}>·</AppText>
}
