import { useEffect, useState } from 'react'
import { Pressable } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AppText, interactive, linkProps } from '../ui'
import { useWorkoutSession } from '../../lib/lyftr'
import { useSentLimits } from '../../shop'
import { noteTold, openPro, proHref, useSuggestionsLeft, useTold } from '../../shop/free'
import { ProMark } from './ProMark'

/** Says that the free suggested weights are used up, on one visit to an exercise's page and never again. Not while a workout runs. */
export function TipsUsed() {
  const { t } = useTranslation()
  const count = useSentLimits().suggestions ?? 0
  const left = useSuggestionsLeft()
  const told = useTold()
  const running = useWorkoutSession((s) => s.session !== null)
  const [here, setHere] = useState(false)
  const now = left === 0 && told === false && !running
  useEffect(() => {
    if (!now) return
    setHere(true)
    noteTold()
  }, [now])
  if (!here || left !== 0 || running) return null
  const says = t('pro.free.tipsUsed', { count })
  const link = linkProps(proHref('weights'), () => openPro('weights'))
  return (
    <Pressable
      {...link}
      accessibilityLabel={`${says} ${t('pro.tablePro')}`}
      className={`min-h-11 flex-row items-center gap-3 active:opacity-60 ${interactive('hover:opacity-80')}`}
    >
      <AppText variant="caption" color="secondary" className="min-w-0 flex-1">{says}</AppText>
      <ProMark />
    </Pressable>
  )
}
