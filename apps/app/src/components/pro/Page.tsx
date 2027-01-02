// A Pro page: one bright colour edge to edge with a lighter circle, a close button, and a
// column that scrolls when the screen or the text size asks for it.
import type { ReactNode } from 'react'
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { useTranslation } from '@lyftr/shared'
import { HIDDEN } from '../ui/hidden'
import { Icon } from '../ui/Icon'
import { X } from '../ui/icons'
import { PRESS, interactive } from '../ui/interaction'
import { INK } from './colors'

const CIRCLE = 540

/** Space above the first line, where the close button sits. */
export function usePageTop(): number {
  const { top } = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  return Math.max(top + 8, height < 700 ? 16 : 52)
}

export function Page({ color, circle, onClose, footer, children }: { color: string; circle: string; onClose: () => void; /** Stays at the bottom while the rest scrolls. */ footer?: ReactNode; children: ReactNode }) {
  const { t } = useTranslation()
  const top = usePageTop()
  return (
    <View className="flex-1 overflow-hidden" style={{ backgroundColor: color }}>
      {/* The page is bright in both themes. */}
      <StatusBar style="dark" />
      <View {...HIDDEN} pointerEvents="none" className="absolute items-center" style={{ left: 0, right: 0, top: 70 }}>
        <View style={{ width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, backgroundColor: circle }} />
      </View>
      <View role={Platform.OS === 'web' ? 'main' : undefined} className="flex-1">
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View className="w-full max-w-[460px] flex-1 self-center">
            {/* Scrolls with the page, so it never lies over the table. First, so it is reached first. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('pro.close')}
              onPress={onClose}
              className={`absolute right-2 h-11 w-11 items-center justify-center rounded-full ${PRESS.control} ${interactive('hover:bg-black/10')}`}
              style={{ top: top - 6, zIndex: 1 }}
            >
              <Icon icon={X} size={22} color={INK} strokeWidth={2.4} />
            </Pressable>
            {children}
          </View>
        </ScrollView>
        {footer}
      </View>
    </View>
  )
}
