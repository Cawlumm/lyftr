import { memo, useRef } from 'react'
import { Pressable, View, useWindowDimensions } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import { useTheme } from '../../theme/useTheme'
import { AppText } from './Typography'
import { Icon } from './Icon'
import { Delete } from './icons'
import { interactive } from './interaction'
import { decimalMark } from './numberLine'
import { SHEET_SOFT } from './sheetColors'

const ROWS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['.', '0', 'del']] as const

// Our own number pad: it never covers the number the way the system keyboard does, and it writes
// the separator the person reads. Pad.tsx is what puts it on a screen.
export const NumberKeys = memo(function NumberKeys({ decimal, onKey }: { decimal: boolean; onKey: (key: string) => void }) {
  return (
    <View className="gap-[7px] px-[22px] pt-2">
      {ROWS.map((row) => (
        <View key={row[0]} className="flex-row gap-[7px]">
          {row.map((key) => (key === '.' && !decimal ? <View key={key} className="flex-1" /> : <Key key={key} name={key} onKey={onKey} />))}
        </View>
      ))}
    </View>
  )
})

// Each key is its own responder and counts as the finger touches it: a second thumb that comes down
// before the first has lifted takes nothing from it.
function Key({ name, onKey }: { name: string; onKey: (key: string) => void }) {
  const { t } = useTranslation()
  const { colors, isDark } = useTheme()
  const short = useWindowDimensions().height < 700
  const counted = useRef(false)
  const type = () => { haptic.tap(); onKey(name) }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name === 'del' ? t('common.delete') : name === '.' ? decimalMark() : name}
      onPressIn={() => { counted.current = true; type() }}
      // Only for what presses without touching: assistive tech.
      onPress={() => { if (!counted.current) type(); counted.current = false }}
      style={{ backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] }}
      className={`${short ? 'min-h-11' : 'min-h-[52px]'} flex-1 items-center justify-center rounded-2xl active:opacity-60 ${interactive('hover:opacity-80')}`}
    >
      {name === 'del'
        ? <Icon icon={Delete} size="lg" color={colors.txPrimary} />
        : <AppText variant="heading" role={undefined} className="text-[25px] leading-[30px]" maxFontSizeMultiplier={1.4}>{name === '.' ? decimalMark() : name}</AppText>}
    </Pressable>
  )
}
