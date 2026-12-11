import { ActivityIndicator, Pressable, View } from 'react-native'
import { ChevronRight, Star } from '../ui/icons'
import { useTranslation, type FoodSearchResult } from '@lyftr/shared'
import { AppText, touchTarget } from '../ui'
import { PRESS } from '../ui/interaction'
import { useTheme } from '../../theme/useTheme'
import { FoodThumb } from './FoodImage'
import { MacroSummary } from './MacroSummary'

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
  /** First row of its list has no top divider. */
  first?: boolean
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
  item, onPress, favorited, onToggleFavorite, togglingFavorite = false, loading = false, first = false,
}: Props) {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const detail = [item.brand, item.serving_size].filter(Boolean).join(' · ')

  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      className={`w-full flex-row items-center gap-3 px-4 py-3 ${first ? '' : 'border-t border-surface-border'} ${PRESS.row}`}
    >
      <FoodThumb src={item.image_url} />
      <View className="min-w-0 flex-1">
        <AppText variant="bodySemibold" numberOfLines={2}>{item.name}</AppText>
        {detail ? <AppText variant="caption" color="muted" numberOfLines={1} className="mt-0.5">{detail}</AppText> : null}
        <MacroSummary calories={item.calories} protein={item.protein} carbs={item.carbs} fat={item.fat} />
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
