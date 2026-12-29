import type { ReactNode } from 'react'
import { Image, Pressable, View } from 'react-native'
import { AppText, Button, interactive } from '../ui'
import { Play } from '../ui/icons'
import { PRESS, TOUCH_MIN } from '../ui/interaction'
import { BRAND_IMAGES, MASCOT_FIGURE } from '../ui/brand'
import { useNarrow } from '../../lib/useNarrow'

const MASCOT = 150
// A longer sentence is set smaller, so it stays on one line of a usual phone.
const LONG = 24

export interface HeroButton {
  title: string
  /** Outline: the day asks for nothing, so the way to train anyway does not shout. */
  outline?: boolean
  play?: boolean
  busy?: boolean
  busyTitle?: string
  onPress: () => void
}

export interface QuietButton { title: string; disabled?: boolean; onPress: () => void }

interface Props {
  title: string
  sub?: string
  /** Between the words and the button: the week. */
  rack: ReactNode
  main: HeroButton
  quiet?: QuietButton
  /** A second one under it. */
  also?: QuietButton
  error?: string
  /** The mascot stands beside the words, on a day off only. */
  buddy?: boolean
  /** The stack with him on it, under the words: `line` and `ahead` stand at its left. */
  tower?: { node: ReactNode; line: string; /** What comes next on the way up. */ ahead?: string; /** He stands alone, in the middle. */ alone?: boolean; /** A short phone: smaller words, so the button stays in sight. */ low: boolean }
  /** The wide window: the button stands at the left of its column. */
  wide?: boolean
}

// The top of Home: the day's name, what it holds, the week, and the one main button.
export function HomeHero({ title, sub, rack, main, quiet, also, error, buddy = false, tower, wide = false }: Props) {
  // Beside the figure a small phone leaves the words a word to a line: there they stand over it.
  const over = useNarrow()
  return (
    <View testID="home-next">
      <View className={buddy ? 'min-h-[112px] pr-[128px]' : ''} >
        <AppText variant="display" headingLevel={1} numberOfLines={3} className={`mt-1 font-display ${tower?.low ? 'text-[27px] leading-[32px]' : tower && title.length > LONG ? 'text-[28px] leading-[34px]' : tower ? 'text-[31px] leading-[37px]' : 'text-[40px] leading-[48px]'}`}>{title}</AppText>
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
      {tower ? (
        <View testID="home-tower" className={`${tower.low ? 'mt-1' : 'mt-3'} ${over ? 'items-center gap-1' : `flex-row items-end gap-3 ${tower.alone ? 'justify-center' : 'justify-between'}`}`}>
          {tower.alone ? null : (
            <View className={over ? 'self-stretch' : 'min-w-0 flex-1 pb-3'} testID="home-plates">
              {tower.line ? <AppText variant="subheading" style={{ fontVariant: ['tabular-nums'] }}>{tower.line}</AppText> : null}
              {tower.ahead ? <AppText variant="body" color="secondary" style={{ fontVariant: ['tabular-nums'] }}>{tower.ahead}</AppText> : null}
            </View>
          )}
          {tower.node}
        </View>
      ) : null}
      <View className={tower ? 'mt-4' : 'mt-3'}>{rack}</View>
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
      {quiet ? [quiet, ...(also ? [also] : [])].map((q) => (
        <Pressable
          key={q.title}
          onPress={q.onPress}
          disabled={q.disabled}
          accessibilityRole="button"
          style={{ minHeight: TOUCH_MIN }}
          className={`mt-0.5 items-center justify-center self-center rounded-full px-4 ${PRESS.control} ${interactive('hover:opacity-80')}`}
        >
          <AppText variant="bodySemibold" color="secondary">{q.title}</AppText>
        </Pressable>
      )) : <View className="h-3" />}
    </View>
  )
}
