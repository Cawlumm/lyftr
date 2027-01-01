// The one pop-up: how many push-ups, asked after a finished workout's Done. When it may come is
// decided in entrances.ts.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ScrollView, useWindowDimensions, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { offered, recapYearFor, todayStr, useTranslation, yearReview, yearReviewDismissedKey } from '@lyftr/shared'
import { notePopup, takeAsked } from '../../lib/asked'
import type { Finished } from '../../lib/finished'
import { useServerInfo, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { useOnPhone } from '../../lib/onPhone'
import { storage } from '../../lib/storage'
import { useAccess } from '../../shop'
import { loadTrySettings, useTrySettings } from '../../shop/trySettings'
import { backupDue } from '../dashboard/useBackupDue'
import { AppText, Button, Sheet } from '../ui'
import { Answers, Hop } from './Ask'
import { readWorkouts } from './data'
import { FIRST_ANSWER, POPUP_ANSWERS, popupTurn, priced } from './entrances'
import { keep, keepEntry, loadGoals, useGoalStore } from './store'

export interface FinishPopup {
  /** At Done. True: the question is up, and `leave` is called once it is gone. */
  ask: () => boolean
  sheet: ReactNode
}

export function useFinishPopup(finish: Finished, leave: () => void): FinishPopup {
  const { t } = useTranslation()
  const access = useAccess()
  const info = useServerInfo()
  const onPhone = useOnPhone()
  const { height } = useWindowDimensions()
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const answered = useRef(false)
  // Null until everything that could ask instead has been looked at.
  const [other, setOther] = useState<{ backup: boolean; review: boolean } | null>(null)
  const [asked] = useState(takeAsked)

  useEffect(() => {
    let gone = false
    const look = async () => {
      await Promise.all([loadTrySettings(), loadGoals()])
      await readWorkouts()
      const { year, showBanner } = recapYearFor(todayStr())
      const review = showBanner && yearReview(info) && (await storage.get(yearReviewDismissedKey(year))) == null
      const backup = onPhone && (await backupDue())
      if (!gone) setOther({ review, backup })
    }
    // Not known is not asked.
    void look().catch(() => {})
    return () => { gone = true }
  }, [info, onPhone])

  const ask = () => {
    if (open) return true
    const kept = useGoalStore.getState()
    const turn = other === null ? 'no' : popupTurn({
      shown: offered(access) && useTrySettings.getState().goals, today: todayStr(), entry: kept.entry, standing: kept, facts: kept.facts,
      equipment: useSettingsStore.getState().settings.equipment, running: useWorkoutSession.getState().session !== null, access,
      intro: kept.intro !== null, stopped: finish.recap.share !== 'all',
      otherAsks: other.backup || asked,
      // The progression review is a question of its own, on the page under this one.
      again: other.review || (!finish.first && !!finish.progression?.count),
    })
    if (turn === 'wait') keepEntry({ waited: true })
    if (turn !== 'now') return false
    notePopup()
    keepEntry({ popup: todayStr() })
    setMounted(true)
    setOpen(true)
    return true
  }
  const no = () => {
    keepEntry({ away: true })
    setOpen(false)
  }
  const answer = (value: (typeof POPUP_ANSWERS)[number]) => {
    answered.current = true
    keepEntry({ opened: true })
    keep({ intro: { goal: 'pushups', page: 'why', answers: [FIRST_ANSWER[value]], asked: true } })
    setOpen(false)
  }
  const closed = () => {
    leave()
    if (answered.current) router.push('/goal-start?goal=pushups' as Href)
  }

  const sheet = mounted ? (
    <Sheet open={open} onClose={no} onClosed={closed} labelledBy="goal-popup-title" width="sm">
      <ScrollView testID="goal-popup" style={{ maxHeight: height * 0.8 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingHorizontal: 22 }}>
        <View className="flex-row items-center gap-3">
          <Hop pose="mascotLens" size={88} />
          <AppText nativeID="goal-popup-title" variant="heading" headingLevel={2} className="min-w-0 flex-1">{t('goals.entry.ask')}</AppText>
        </View>
        <Answers<(typeof POPUP_ANSWERS)[number]> label={t('goals.entry.ask')} answers={POPUP_ANSWERS.map((value) => ({ value, label: t(`goals.entry.answer.${value}`) }))} onPick={answer} />
        <AppText variant="body" color="secondary" className="text-center">{t('goals.entry.askSays')}</AppText>
        {priced(access) ? <AppText variant="bodySemibold" className="text-center">{t('goals.entry.price')}</AppText> : null}
        <Button title={t('goals.entry.notNow')} variant="secondary" size="pill" onPress={no} />
      </ScrollView>
    </Sheet>
  ) : null

  return { ask, sheet }
}
