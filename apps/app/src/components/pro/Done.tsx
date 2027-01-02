// Right after buying, or after a restore found the purchase.
import { useEffect, useState } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { useTranslation, type ProStore } from '@lyftr/shared'
import { AppText } from '../ui'
import { PRESS, interactive } from '../ui/interaction'
import { client } from '../../lib/lyftr'
import { shop } from '../../shop'
import { fit } from '../../shop/fit'
import { useTrySettings } from '../../shop/trySettings'
import { Confetti } from './Confetti'
import { Mascot } from './Mascot'
import { Page, usePageTop } from './Page'
import { INK, YELLOW, YELLOW_LIGHT } from './colors'

/**
 * A program whose week can be changed: one with a day to train. Null where there is none, or nothing
 * to change it with. Asked when the Pro page opens, so the button is right when it is first drawn.
 */
export function useProgramToChange(): number | null {
  const on = useTrySettings((s) => s.fit)
  const [id, setId] = useState<number | null>(null)
  useEffect(() => {
    if (!shop || !fit || !on) return
    let gone = false
    client.programAPI.list({ limit: 100 }).then((list) => {
      if (!gone) setId((list ?? []).find((p) => (p.days ?? []).some((d) => !d.is_rest_day))?.id ?? null)
    }, () => {})
    return () => { gone = true }
  }, [on])
  return on ? id : null
}

// The app's Button takes its colours from the theme; on the yellow page they are the same in both.
function InkButton({ title, onPress, outline = false }: { title: string; onPress: () => void; outline?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={`min-h-[60px] items-center justify-center rounded-full border-2 px-6 py-2 ${PRESS.control} ${interactive('hover:opacity-90')}`}
      style={{ borderColor: INK, backgroundColor: outline ? 'transparent' : INK }}
    >
      <AppText role="none" variant="heading" className="text-center text-[19px] leading-[24px]" style={{ color: outline ? INK : '#ffffff' }}>{title}</AppText>
    </Pressable>
  )
}

const CAME_FOR = ['exercises', 'scans', 'chart', 'muscles', 'weights'] as const
type CameFor = (typeof CAME_FOR)[number]
/** Somebody stopped at a limit goes back to what they were doing, not on to their week. */
export const goesBack = (from?: string): boolean => from === 'limit' || CAME_FOR.some((f) => f === from)

interface Props {
  how: 'on' | 'back'
  stillSubscribed: boolean
  /** The other phone's store, where that one holds the subscription. */
  other?: ProStore | null
  /** The program the button goes to; null closes the page. */
  program: number | null
  /** The account had a limit on routines, which is gone now. */
  limited?: boolean
  /** It was opened from a goal's climb, and goes back there. */
  climb?: boolean
  /** What they tapped to come here. */
  from?: string
  /** The store's page for a subscription did not open. */
  failed: boolean
  onManage: () => void
  onClose: () => void
}

export function Done({ how, stillSubscribed, other, program, limited, climb, from, failed, onManage, onClose }: Props) {
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
  const top = usePageTop()
  const onward = () => {
    onClose()
    if (program !== null) router.navigate(`/programs/${program}` as Href)
  }
  const ink = { color: INK }
  const cameFor: CameFor | undefined = CAME_FOR.find((f) => f === from)
  const line = cameFor ? t(`pro.onFor.${cameFor}`) : program !== null ? t('pro.onWeek') : limited ? t('pro.onPlain') : null
  return (
    <View className="flex-1">
      <Page color={YELLOW} circle={YELLOW_LIGHT} onClose={onClose}>
        <View className="flex-1 px-5 pb-10" style={{ paddingTop: top + 44 }} accessibilityLiveRegion="polite">
          <View style={{ flexGrow: 1 }}>
            {/* Behind him and down to the words, never across them. */}
            <Confetti above={top + 44} drop={height * 0.6} />
            <Mascot pose="mascotJump" jumps />
          </View>
          <View className="gap-2.5 pb-10 pt-4">
            <AppText variant="display" headingLevel={1} className="text-center text-[48px] leading-[57px]" style={ink}>{t(how === 'on' ? 'pro.on' : 'pro.back')}</AppText>
            {line === null ? null : <AppText variant="bodySemibold" className="text-center text-[17px] leading-[24px]" style={ink}>{line}</AppText>}
          </View>
          <View className="gap-3">
            {stillSubscribed ? (
              <>
                <AppText variant="bodySemibold" className="text-center" style={ink}>{t('pro.stillSubscribed')}</AppText>
                {other ? <AppText variant="body" className="text-center" style={ink}>{t(`pro.there.${other}`)}</AppText> : null}
                {other === 'apple' ? null : <InkButton title={t('pro.manage')} onPress={onManage} outline />}
              </>
            ) : null}
            {failed ? <AppText accessibilityRole="alert" variant="bodySemibold" className="text-center" style={ink}>{t('pro.noPrices')}</AppText> : null}
            <InkButton title={t(climb ? 'pro.backToClimb' : program === null ? 'pro.done' : 'pro.fitWeek')} onPress={onward} />
          </View>
        </View>
      </Page>
    </View>
  )
}
