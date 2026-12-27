import type { ReactNode } from 'react'
import { Image, Pressable, View } from 'react-native'
import { AppText, Button, interactive } from '../ui'
import { Play } from '../ui/icons'
import { PRESS, TOUCH_MIN } from '../ui/interaction'
import { BRAND_IMAGES, MASCOT_FIGURE } from '../ui/brand'

const MASCOT = 150

export interface HeroButton {
  title: string
  /** Outline: the day asks for nothing, so the way to train anyway does not shout. */
  outline?: boolean
  play?: boolean
  busy?: boolean
  busyTitle?: string
  onPress: () => void
}

interface Props {
  title: string
  sub?: string
  /** Between the words and the button: the week. */
  rack: ReactNode
  main: HeroButton
  quiet?: { title: string; disabled?: boolean; onPress: () => void }
  error?: string
  /** The mascot stands beside the words, on a day off only. */
  buddy?: boolean
  /** The wide window: the button stands at the left of its column. */
  wide?: boolean
}

// The top of Home: the day's name, what it holds, the week, and the one main button.
export function HomeHero({ title, sub, rack, main, quiet, error, buddy = false, wide = false }: Props) {
  return (
    <View testID="home-next">
      <View className={buddy ? 'min-h-[112px] pr-[128px]' : ''}>
        <AppText variant="display" headingLevel={1} numberOfLines={3} className="mt-1 font-display text-[40px] leading-[48px]">{title}</AppText>
        {sub ? <AppText variant="body" color="secondary" className="mt-1">{sub}</AppText> : null}
        {buddy ? (
          <Image
            source={BRAND_IMAGES.mascotRest}
            accessible={false}
            aria-hidden
            style={{ position: 'absolute', right: -MASCOT * (1 - MASCOT_FIGURE.mascotRest.right), top: -10, width: MASCOT, height: MASCOT }}
          />
        ) : null}
      </View>
      <View className="mt-3">{rack}</View>
      {error ? <AppText variant="body" color="error" role="alert" className="mt-2">{error}</AppText> : null}
      <View className={`mt-[14px] w-full max-w-[380px] ${wide ? 'self-start' : 'self-center'}`}>
        <Button
          size="pill"
          variant={main.outline ? 'secondary' : 'primary'}
          icon={main.play ? Play : undefined}
          title={main.title}
          loading={main.busy}
          loadingTitle={main.busyTitle}
          onPress={main.onPress}
          className="min-h-[56px]"
        />
      </View>
      {quiet ? (
        <Pressable
          onPress={quiet.onPress}
          disabled={quiet.disabled}
          accessibilityRole="button"
          style={{ minHeight: TOUCH_MIN }}
          className={`mt-0.5 items-center justify-center self-center rounded-full px-4 ${PRESS.control} ${interactive('hover:opacity-80')}`}
        >
          <AppText variant="bodySemibold" color="secondary">{quiet.title}</AppText>
        </Pressable>
      ) : <View className="h-3" />}
    </View>
  )
}
