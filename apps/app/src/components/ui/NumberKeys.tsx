import { memo, useRef } from 'react'
import { Platform, Pressable, View, useWindowDimensions, type GestureResponderEvent } from 'react-native'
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
const GAP = 7

/** The key under a finger, from where it is on the key `name` that the touch was reported on. Android
 *  reports every finger of a touch on the view the first one landed on. */
export function keyUnder(name: string, at: { x: number; y: number }, size: { width: number; height: number }): string | null {
  const row = ROWS.findIndex((r) => (r as readonly string[]).includes(name))
  const column = (ROWS[row] as readonly string[]).indexOf(name)
  const steps = (offset: number, length: number) => (length > 0 && Number.isFinite(offset) ? Math.floor((offset + GAP / 2) / (length + GAP)) : 0)
  return ROWS[row + steps(at.y, size.height)]?.[column + steps(at.x, size.width)] ?? null
}

// Our own number pad: it never covers the number the way the system keyboard does, and it writes
// the separator the person reads. Pad.tsx is what puts it on a screen.
export const NumberKeys = memo(function NumberKeys({ decimal, onKey }: { decimal: boolean; onKey: (key: string) => void }) {
  return (
    <View className="px-[22px] pt-2" style={{ gap: GAP }}>
      {ROWS.map((row) => (
        <View key={row[0]} className="flex-row" style={{ gap: GAP }}>
          {row.map((key) => (key === '.' && !decimal ? <View key={key} className="flex-1" /> : <Key key={key} name={key} decimal={decimal} onKey={onKey} />))}
        </View>
      ))}
    </View>
  )
})

// A key counts as the finger comes down, from the touch itself: a press will not do, because React
// Native lets one thing be pressed at a time and drops a second thumb that lands before the first lifts.
function Key({ name, decimal, onKey }: { name: string; decimal: boolean; onKey: (key: string) => void }) {
  const { t } = useTranslation()
  const { colors, isDark } = useTheme()
  const short = useWindowDimensions().height < 700
  const counted = useRef(false)
  const size = useRef({ width: 0, height: 0 })
  const type = (key: string) => { haptic.tap(); onKey(key) }
  const down = () => { counted.current = true; type(name) }
  const touch = (e: GestureResponderEvent) => {
    counted.current = true
    const { locationX: x, locationY: y } = e.nativeEvent
    const key = keyUnder(name, { x, y }, size.current)
    if (key && (key !== '.' || decimal)) type(key)
  }
  // After the press that the same touch may end in.
  const up = () => { setTimeout(() => { counted.current = false }, 0) }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name === 'del' ? t('common.delete') : name === '.' ? decimalMark() : name}
      {...(Platform.OS === 'web' ? { onPointerDown: down, onPointerUp: up, onPointerCancel: up } : { onTouchStart: touch, onTouchEnd: up, onTouchCancel: up })}
      onLayout={(e) => { size.current = e.nativeEvent.layout }}
      // Only for what presses without touching: assistive tech.
      onPress={() => { if (!counted.current) type(name) }}
      style={{ backgroundColor: SHEET_SOFT[isDark ? 'dark' : 'light'] }}
      className={`${short ? 'min-h-11' : 'min-h-[52px]'} flex-1 items-center justify-center rounded-2xl active:opacity-60 ${interactive('hover:opacity-80')}`}
    >
      {name === 'del'
        ? <Icon icon={Delete} size="lg" color={colors.txPrimary} />
        : <AppText variant="heading" role={undefined} className="text-[25px] leading-[30px]" maxFontSizeMultiplier={1.4}>{name === '.' ? decimalMark() : name}</AppText>}
    </Pressable>
  )
}
