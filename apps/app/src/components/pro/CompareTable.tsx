// Free next to Pro. A row is one line in `rowsOf`; a screen reader hears it as one sentence.
import { Platform, View } from 'react-native'
import { useTranslation, type FreeLimits } from '@lyftr/shared'
import { AppText, COMPACT_MAX_FONT_SCALE, SR_ONLY } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { useTheme } from '../../theme/useTheme'
import { INK, YELLOW } from './colors'
import { rowsOf } from './parts'

// Wide enough for "No limit" and "Sin límite".
// The margin keeps its words off the yellow column.
const FREE_COL = 'mr-2 w-[76px] items-center justify-center'
const PRO_COL = 'w-[84px] items-center justify-center self-stretch px-1'

const Cell = ({ children, color }: { children: string; color: string }) => (
  <AppText variant="bodySemibold" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-center font-sans-heavy" style={{ color }}>{children}</AppText>
)

export function CompareTable({ sent }: { sent: FreeLimits }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const list = rowsOf(t, sent)
  const web = Platform.OS === 'web'
  const pro = { backgroundColor: YELLOW }
  return (
    <View>
      <AppText variant="caption" color="secondary" className="pb-1">{t('pro.freeBasics')}</AppText>
      {/* The column names are said again in every row's sentence. */}
      <View className={list.length ? 'flex-row items-center' : 'hidden'} {...HIDDEN}>
        <View className="min-w-0 flex-1" />
        <View className={FREE_COL}>
          <AppText variant="heading" role="none" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-[17px] leading-[22px]" style={{ color: colors.txMuted }}>{t('pro.tableFree')}</AppText>
        </View>
        <View className={`${PRO_COL} rounded-t-[20px] pb-1 pt-2.5`} style={pro}>
          <AppText variant="heading" role="none" maxFontSizeMultiplier={COMPACT_MAX_FONT_SCALE} className="text-[17px] leading-[22px]" style={{ color: INK }}>{t('pro.tablePro')}</AppText>
        </View>
      </View>
      {list.map((row, i) => {
        const name = t(`pro.rows.${row.key}`)
        const does = row.key === 'week' ? t('pro.does.week') : null
        const sentence = t('pro.rowSays', { name: does ? `${name}, ${does}` : name, free: row.free, pro: row.pro })
        const last = i === list.length - 1
        return (
          <View key={row.key} testID={`pro.rows.${row.key}`} accessible={!web} accessibilityLabel={web ? undefined : sentence} className="flex-row items-center">
            {web ? <AppText style={SR_ONLY}>{sentence}</AppText> : null}
            <View className="min-w-0 flex-1 py-1 pr-1" {...HIDDEN}>
              <AppText variant="bodySemibold">{name}</AppText>
              {does ? <AppText variant="caption" color="secondary">{does}</AppText> : null}
            </View>
            <View className={`${FREE_COL} min-h-[38px]`} {...HIDDEN}>
              <Cell color={colors.txMuted}>{row.free}</Cell>
            </View>
            <View className={`${PRO_COL} min-h-[38px] ${last ? 'rounded-b-[20px] pb-1' : ''}`} style={pro} {...HIDDEN}>
              <Cell color={INK}>{row.pro}</Cell>
            </View>
          </View>
        )
      })}
    </View>
  )
}
