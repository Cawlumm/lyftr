import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Check } from './icons'
import { touchTarget, webToggle } from './interaction'
import { useTheme } from '../../theme/useTheme'

const BOX = 24
const hit = touchTarget(BOX, BOX)

interface Props {
  checked: boolean
  onChange: (next: boolean) => void
  // What the control says to a screen reader. The visible label may hold links, which a
  // checkbox's name cannot, so it is given as plain text here.
  accessibilityLabel: string
  // Shown beside the box. Tapping its plain text toggles too; a link inside it must stop its own
  // press from reaching this one.
  children: ReactNode
  disabled?: boolean
}

// A single yes/no box with its sentence. The pressable is the box alone (at least 44x44, padded
// out around the 24px square); the sentence sits beside it, outside the checkbox element, so a
// link in it is not an interactive control nested inside another.
export function Checkbox({ checked, onChange, accessibilityLabel, children, disabled }: Props) {
  const { accent, colors } = useTheme()
  const toggle = () => { if (!disabled) onChange(!checked) }
  return (
    <View className="flex-row items-center gap-1">
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ checked, disabled: !!disabled }}
        disabled={disabled}
        onPress={toggle}
        className={hit.outer}
        style={hit.style}
        {...webToggle(checked, toggle)}
      >
        <View
          className={hit.inner}
          style={{
            width: BOX,
            height: BOX,
            borderRadius: 7,
            borderWidth: 1.5,
            alignItems: 'center',
            justifyContent: 'center',
            // Both states hold 3:1 (WCAG 1.4.11) against the page in either theme: the empty box
            // is outlined in the secondary text colour, the filled one in the accent.
            borderColor: checked ? accent : colors.txSecondary,
            backgroundColor: checked ? accent : colors.overlay,
          }}
        >
          {checked ? <Check size={15} color={colors.txInverse} strokeWidth={3.5} /> : null}
        </View>
      </Pressable>
      <Text
        onPress={toggle}
        importantForAccessibility="no"
        style={{ flex: 1, color: colors.txSecondary, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, lineHeight: 20 }}
      >
        {children}
      </Text>
    </View>
  )
}
