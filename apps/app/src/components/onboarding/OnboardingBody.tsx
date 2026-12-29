import { useEffect, useRef, type ReactNode } from 'react'
import { AccessibilityInfo, Platform, ScrollView, View, type Text } from 'react-native'
import Animated from 'react-native-reanimated'
import { Arrive, useLayer } from '../ui/Arrive'
import { AppText } from '../ui/Typography'
import { BODY_BOTTOM, BODY_GAP, BODY_TOP } from './bodyLayout'
import { useCompact } from './stage'
import { useLeaving } from './useLeaving'

export interface BodyProps {
  title: string
  subtitle?: string
  /** When the words arrive, ms, for a step where something has to pass them first. */
  titleDelay?: number
  titleFadeMs?: number
  /** A few short answers: they stand in the middle of the room left under the question. */
  middle?: boolean
  /** Told how tall the words are, by a step that lays the barbell out under them. */
  onWords?: (height: number) => void
  children: ReactNode
}

// The button that was tapped stays under the finger while the question above it changes, so a
// screen reader is taken to the new question, and a keyboard starts from the top of it.
function useAnnounce(title: string) {
  const heading = useRef<Text>(null)
  const layer = useLayer()
  const arrived = layer?.arrives && !layer.leaving
  useEffect(() => {
    if (!arrived || !heading.current) return
    if (Platform.OS === 'web') (heading.current as unknown as HTMLElement).focus?.({ preventScroll: true })
    else AccessibilityInfo.sendAccessibilityEvent(heading.current as never, 'focus')
  }, [arrived, title])
  return heading
}

// What a step asks or shows: the question, one line under it, and its content, which scrolls.
export function OnboardingBody({ title, subtitle, titleDelay, titleFadeMs, middle = false, onWords, children }: BodyProps) {
  const leaving = useLeaving()
  const compact = useCompact()
  const heading = useAnnounce(title)
  return (
    <Animated.View style={[{ flex: 1 }, leaving]}>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingBottom: BODY_BOTTOM }}>
        <View style={{ flexGrow: 1, paddingTop: BODY_TOP, gap: BODY_GAP }}>
          <View onLayout={onWords ? (e) => onWords(e.nativeEvent.layout.height) : undefined}>
            <Arrive at={0} delay={titleDelay} fadeMs={titleFadeMs}>
              <View className="gap-2">
                <AppText {...({ ref: heading, tabIndex: -1 } as object)} variant="title" headingLevel={1} className={`outline-none ${compact ? 'text-[27px] leading-[32px]' : 'text-[32px] leading-[38px]'}`}>{title}</AppText>
                {subtitle ? <AppText variant="body" color="secondary">{subtitle}</AppText> : null}
              </View>
            </Arrive>
          </View>
          {middle ? <View testID="step-middle" className="grow justify-center">{children}</View> : children}
        </View>
      </ScrollView>
    </Animated.View>
  )
}
