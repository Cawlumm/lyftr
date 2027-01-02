// The founder's switches for the paid flow. Dev only (app/try.tsx); no release build has it.
import { useEffect } from 'react'
import { ScrollView, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { Alert, Button, PageHeader, Screen, SettingsGroup, SettingsRow, Toggle, scrollBleed } from '../ui'
import { SheetPill } from '../ui/SheetPill'
import { answered, forgetShop, refreshShop, setWaiting, shop, useSentLimits, useShop } from '../../shop'
import { approveFake, fakeEnded, fakeRecord, fakeTrial, loadFake, resetFake, setFake, useFakeStore, type FakeNext } from '../../shop/fake'
import { forgetEntrances, NextReminder } from '../../shop/goals'
import { loadTrySettings, resetTrySettings, setTrySettings, TRY_LIMITS, useTrySettings } from '../../shop/trySettings'

const NEXT = [['succeed', 'try.succeed'], ['fail', 'try.fail'], ['cancel', 'try.cancel'], ['waiting', 'try.approval'], ['silent', 'try.silent']] as const satisfies readonly (readonly [FakeNext, string])[]
const SELLS = ['week', 'weights', 'charts', 'muscles', 'programs', 'exercises', 'scans', 'goals'] as const
type Now = 'none' | 'trial' | 'trialCancelled' | 'yearly' | 'monthly' | 'once' | 'ended' | 'waiting'
const NOW = [['none', 'try.none'], ['trial', 'try.trial'], ['trialCancelled', 'try.trialCancelled'], ['yearly', 'try.yearly'], ['monthly', 'try.monthly'], ['once', 'try.once'], ['ended', 'try.ended'], ['waiting', 'try.waiting']] as const satisfies readonly (readonly [Now, string])[]

// Sets what the store holds and what the phone last heard, as if the store had just said it.
async function setNow(now: Now) {
  const record = now === 'ended' ? fakeEnded() : now === 'none' || now === 'waiting' ? { status: 'none' as const } : now === 'trial' ? fakeTrial('runs') : now === 'trialCancelled' ? fakeTrial('cancelled') : fakeRecord(now)
  await setFake({ holds: record, pending: now === 'waiting' ? 'yearly' : null })
  await refreshShop()
  // An unanswering store would leave the old answer standing, so it is set here too.
  answered(record)
  setWaiting(now === 'waiting')
}

export function TryScreen() {
  const { t } = useTranslation()
  const { ownServer, closed, fit, history, away, goals } = useTrySettings()
  const limits = useSentLimits()
  const { next, restoreFinds, pending, trial } = useFakeStore()
  const kept = useShop((s) => s.kept)
  const waiting = useShop((s) => s.waiting)

  useEffect(() => {
    void loadTrySettings()
    void loadFake()
    void refreshShop()
  }, [])

  const shown: Now = waiting ? 'waiting' : kept?.status === 'on' ? (kept.trial === 'runs' ? 'trial' : kept.trial ? 'trialCancelled' : kept.plan) : kept?.status === 'ended' ? 'ended' : 'none'
  const approve = async () => { await approveFake(); await refreshShop() }
  const reset = async () => {
    await resetFake()
    await resetTrySettings()
    await forgetShop()
    await forgetEntrances()
    await refreshShop()
  }

  return (
    <Screen maxWidth="medium">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <View className="gap-6">
          <PageHeader back={{ onPress: () => (router.canGoBack() ? router.back() : router.replace('/settings')), label: t('common.goBack') }} title={t('try.title')} />

          <SettingsGroup title={t('try.account')}>
            <SettingsRow label={t('try.own')} description={t('try.ownDetail')} right={<Toggle value={ownServer} onValueChange={(on) => { void setTrySettings({ ownServer: on }) }} accessibilityLabel={t('try.own')} />} />
            <SettingsRow label={t('try.limit')} description={t('try.limitDetail')} divider right={<Toggle value={Object.keys(limits).length > 0} onValueChange={(on) => { void setTrySettings({ limits: on ? TRY_LIMITS : null }) }} accessibilityLabel={t('try.limit')} />} />
            <SettingsRow label={t('try.closed')} description={t('try.closedDetail')} divider right={<Toggle value={!!closed} onValueChange={(on) => { void setTrySettings({ closed: on || undefined }) }} accessibilityLabel={t('try.closed')} />} />
          </SettingsGroup>

          {/* A real key is set: the pretend store is not asked, so there is nothing to set it to. */}
          {shop?.needsAccount ? <Alert variant="info">{t('try.realStore')}</Alert> : (
            <>
              <SettingsGroup title={t('try.now')}>
                <View className="flex-row flex-wrap gap-2 pt-1" role="group" aria-label={t('try.now')}>
                  {NOW.map(([value, key]) => <SheetPill key={value} label={t(key)} selected={shown === value} onPress={() => { void setNow(value) }} />)}
                </View>
              </SettingsGroup>

              <SettingsGroup title={t('try.next')}>
                <View className="flex-row flex-wrap gap-2 pt-1" role="group" aria-label={t('try.next')}>
                  {NEXT.map(([value, key]) => <SheetPill key={value} label={t(key)} selected={next === value} onPress={() => { void setFake({ next: value }) }} />)}
                </View>
                <SettingsRow label={t('try.canTrial')} description={t('try.canTrialDetail')} right={<Toggle value={trial} onValueChange={(on) => { void setFake({ trial: on }) }} accessibilityLabel={t('try.canTrial')} />} />
                <SettingsRow divider label={t('try.restoreFinds')} right={<Toggle value={restoreFinds} onValueChange={(on) => { void setFake({ restoreFinds: on }) }} accessibilityLabel={t('try.restoreFinds')} />} />
                {pending ? <Button title={t('try.approve')} variant="secondary" onPress={() => { void approve() }} /> : null}
              </SettingsGroup>
            </>
          )}

          <SettingsGroup title={t('try.fit')}>
            <SettingsRow label={t('try.fit')} description={t('try.fitDetail')} right={<Toggle value={fit} onValueChange={(on) => { void setTrySettings({ fit: on }) }} accessibilityLabel={t('try.fit')} />} />
            <SettingsRow label={t('try.history')} description={t('try.historyDetail')} divider right={<Toggle value={history} onValueChange={(on) => { void setTrySettings({ history: on }) }} accessibilityLabel={t('try.history')} />} />
            <SettingsRow label={t('try.away')} description={t('try.awayDetail')} divider right={<Toggle value={away} onValueChange={(on) => { void setTrySettings({ away: on }) }} accessibilityLabel={t('try.away')} />} />
          </SettingsGroup>

          <SettingsGroup title={t('try.goals')}>
            <SettingsRow label={t('try.goals')} description={t('try.goalsDetail')} right={<Toggle value={goals} onValueChange={(on) => { void setTrySettings({ goals: on }) }} accessibilityLabel={t('try.goals')} />} />
            <NextReminder />
          </SettingsGroup>

          <SettingsGroup title={t('try.sells')}>
            {SELLS.map((key, i) => <SettingsRow key={key} label={t(`pro.rows.${key}`)} value={t('try.built')} divider={i > 0} />)}
          </SettingsGroup>

          <View className="gap-3">
            <Button title={t('try.open')} onPress={() => router.push('/pro' as Href)} />
            <Button title={t('try.reset')} variant="secondary" onPress={() => { void reset() }} />
          </View>
        </View>
      </ScrollView>
    </Screen>
  )
}
