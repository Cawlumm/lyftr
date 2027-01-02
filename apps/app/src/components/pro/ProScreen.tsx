import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { Alert, AppText, Button, ConfirmSheet, interactive, linkProps, Sheet, SheetHead } from '../ui'
import { noteGoalPro } from '../../lib/asked'
import { PRIVACY_URL, TERMS_URL } from '../../lib/siteLinks'
import { goals } from '../../shop/goals'
import { answered, askShopClosed, askPrices, openPurchasesHere, setWaiting, shop, shopAccount, StoreError, useAccess, useKnownPrices, useSentLimits, type ProductId } from '../../shop'
import { storeElsewhere } from '../../shop/shop'
import { CompareTable } from './CompareTable'
import { Done, goesBack, useProgramToChange } from './Done'
import { ManageSubscription } from './Manage'
import { Mascot } from './Mascot'
import { Page, usePageTop } from './Page'
import { Headline, Preview } from './Preview'
import { PartList } from './PartList'
import { partsOf } from './parts'
import { BuyPlan, PlanPicker, usePlans } from './Prices'
import { CORAL, CORAL_LIGHT, INK } from './colors'
import { useScenes } from './useScenes'
import { byStore, proLine, stillBilled, subscribed, trialThen } from './words'

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'))

// 'failed' says nothing was charged, so only a purchase that surely failed may say it.
type Note = 'failed' | 'noAnswer' | 'unsure' | 'elsewhere' | 'held' | 'nothing' | null
const NOTES = { failed: 'pro.failed', noAnswer: 'pro.noPrices', unsure: 'pro.unsure', elsewhere: 'pro.elsewhere', held: 'pro.held' } as const
type Bought = { how: 'on' | 'back'; stillSubscribed: boolean } | null

const BUTTON = { accessibilityRole: 'button' as const }

const LIMIT_OF = { programs: 'programs', exercises: 'exercises', scans: 'scans_a_day' } as const

// How much of the mascot the sheet stands in front of.
const BEHIND = 0.17

function TextLink({ title, onPress, href, disabled, busy }: { title: string; onPress: () => void; href?: string; disabled?: boolean; busy?: boolean }) {
  return (
    <Pressable
      {...(href ? linkProps(href, onPress) : { ...BUTTON, onPress })}
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      className={`min-h-11 min-w-11 items-center justify-center px-2 active:opacity-60 ${interactive('hover:opacity-70', { disabled })}`}
    >
      {busy ? <ActivityIndicator /> : <AppText variant="caption" className="text-center underline">{title}</AppText>}
    </Pressable>
  )
}

const openPage = (url: string) => () => { Linking.openURL(url).catch(() => {}) }

/** The offer, and every answer a purchase can have. `onDone`: where it leads on to when it was not opened
 *  by the person (afterFirst.tsx). */
export function ProScreen({ onDone: close = goBack }: { onDone?: () => void }) {
  const { t } = useTranslation()
  const { shop: offered, record, waiting, closed } = useAccess()
  const { from } = useLocalSearchParams<{ from?: string }>()
  // A link can say anything: without the goal plans nobody came from one.
  const fromGoal = !!goals && from === 'goal'
  const sent = useSentLimits()
  const program = useProgramToChange()
  const top = usePageTop()
  const { bottom } = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const narrow = width < 360
  // Too short for him and what he stands behind both.
  const short = height < 750
  // On a phone this short the three plans would leave the page no room over the button.
  const tight = height < 700
  const tiny = height < 600
  const known = useKnownPrices()
  const [products, setProducts] = useState(known)
  const [noPrices, setNoPrices] = useState<'silent' | 'held' | null>(null)
  const [busy, setBusy] = useState<ProductId | 'restore' | null>(null)
  const [note, setNote] = useState<Note>(null)
  const [done, setDone] = useState<Bought>(null)
  const [onceInstead, setOnceInstead] = useState(false)
  const plans = usePlans(products, onceInstead ? 'pro_once' : undefined)
  const [comparing, setComparing] = useState(false)
  // The product somebody has to say yes to, beside a purchase that still waits.
  const [again, setAgain] = useState<ProductId | null>(null)
  const scenes = useScenes({ from, sent, paused: comparing })
  // One purchase at a time, whatever a second tap asks for before the first is drawn.
  const working = useRef(false)
  // Whether there was a limit before the purchase took it away.
  const limited = useRef(false)
  if (sent.programs != null) limited.current = true

  // A price that changed takes the place of the old one, but never under a purchase.
  if (known !== products && !busy) setProducts(known)

  const loadPrices = useCallback(() => {
    setNoPrices(null)
    if (closed) return
    askPrices().catch((error) => setNoPrices(error instanceof StoreError && error.why === 'held' ? 'held' : 'silent'))
  }, [closed])
  // The page opens with the last prices, and asks again behind them.
  const account = shopAccount()
  useEffect(loadPrices, [loadPrices, account])
  useEffect(() => { void askShopClosed() }, [])
  useEffect(() => { if (fromGoal) noteGoalPro() }, [fromGoal])
  // A purchase with no sure answer is still said after the page was closed.
  const sayUnsure = useCallback(() => openPurchasesHere().then((notes) => { if (notes.some((n) => n.state === 'unsure')) setNote('unsure') }), [])
  useEffect(() => { void sayUnsure() }, [sayUnsure])

  if (!shop || !(offered || closed)) return <Redirect href="/" />
  const store = shop

  const run = async (what: ProductId | 'restore', otherwise: 'failed' | 'noAnswer', job: () => Promise<void>) => {
    if (working.current) return
    working.current = true
    setBusy(what)
    setNote(null)
    try {
      await job()
    } catch (error) {
      setNote(error instanceof StoreError ? error.why : otherwise)
    } finally {
      await sayUnsure()
      working.current = false
      setBusy(null)
    }
  }

  // A purchase that runs when the shop closes is finished on the page it was made on.
  const selling = !closed || (busy !== null && busy !== 'restore')

  const buy = (id: ProductId, anyway?: true) => {
    if (closed) return
    const wasSubscribed = subscribed(record)
    void run(id, 'failed', async () => {
      // Beside a subscription, "once" is only sold to who chose it here.
      const told = { ...(anyway && { again: true }), ...(onceInstead && { instead: true }) }
      const purchase = await (anyway || onceInstead ? store.buy(id, told) : store.buy(id))
      if (purchase.outcome === 'alreadyWaiting') setAgain(id)
      // Cancelled says nothing and stays on the page.
      if (purchase.outcome === 'waiting') setWaiting(true)
      if (purchase.outcome === 'owned') {
        // It is paid for already: a restore that fails does not say that nothing was charged.
        if (!purchase.record) return bringBack('unsure').catch((error) => { throw error instanceof StoreError ? error : new StoreError('unsure') })
        answered(purchase.record)
        return setDone({ how: 'back', stillSubscribed: purchase.record.status === 'on' && !!purchase.record.renews })
      }
      if (purchase.outcome !== 'bought') return
      const bought = purchase.record
      answered(bought)
      setDone({ how: 'on', stillSubscribed: wasSubscribed && id === 'pro_once' && !(bought.status === 'on' && bought.renews === false) })
    })
  }

  // `none`: what to say where the store holds nothing after all.
  const bringBack = async (none: Note) => {
    const found = await store.restore()
    answered(found)
    if (found.status === 'on') setDone({ how: 'back', stillSubscribed: !!found.renews })
    else setNote(none)
  }
  const restore = () => { void run('restore', 'noAnswer', () => bringBack('nothing')) }

  const manage = () => { setNote(null); store.manage().catch(() => setNote('noAnswer')) }
  // Somebody who has Pro is told so; a subscriber may still choose to buy it once.
  const has = record?.status === 'on' && !(onceInstead && selling)

  if (done) {
    return <Done how={done.how} stillSubscribed={done.stillSubscribed} other={storeElsewhere(record)} program={fromGoal || goesBack(from) ? null : program} limited={limited.current} climb={fromGoal} from={from} failed={note !== null} onManage={manage} onClose={close} />
  }

  if (!has && !selling) {
    return (
      <Page color={CORAL} circle={CORAL_LIGHT} onClose={close}>
        <View className="pl-5 pr-14" style={{ paddingTop: top }}>
          <AppText variant="display" headingLevel={1} className="text-[32px] leading-[38px]" style={{ color: INK }}>{t('pro.name')}</AppText>
        </View>
        {short ? <View className="grow pt-4" /> : <Mascot pose="mascotFlex" behind={BEHIND} />}
        <View className="gap-2.5 rounded-t-[34px] bg-surface-raised px-5 pt-5" style={{ paddingBottom: Math.max(bottom, 8) }}>
          {waiting ? <Alert variant="info">{t(byStore('waiting'))}</Alert> : null}
          {note && note !== 'nothing' ? <Alert variant="error">{t(NOTES[note])}</Alert> : null}
          <AppText variant="subheading" role="none">{t('pro.closed')}</AppText>
          <AppText variant="body">{t('pro.closedSays')}</AppText>
          <Button size="pill" title={t('pro.restore')} onPress={restore} loading={busy === 'restore'} />
          {stillBilled(record) ? <ManageSubscription record={record} onManage={manage} /> : null}
          {note === 'nothing' ? <Alert variant="info">{t(byStore('nothing'))}</Alert> : null}
          <View className="flex-row flex-wrap items-center justify-center gap-x-2">
            <TextLink title={t('pro.terms')} href={TERMS_URL} onPress={openPage(TERMS_URL)} />
            <TextLink title={t('pro.privacy')} href={PRIVACY_URL} onPress={openPage(PRIVACY_URL)} />
          </View>
        </View>
      </Page>
    )
  }

  // A build with none of the parts of Pro shows none.
  const preview = !has && scenes.list.length > 0
  const headlines = scenes.list.map((scene) => (scene === 'more' ? t(`pro.headlineMore.${scenes.more}`, { count: sent[LIMIT_OF[scenes.more]] ?? 0 }) : t(`pro.headlines.${scene}`)))
  const size = preview
    ? (tiny ? 'text-[24px] leading-[29px]' : narrow ? 'text-[27px] leading-[33px]' : 'text-[32px] leading-[38px]')
    : (narrow ? 'text-[36px] leading-[43px]' : 'text-[44px] leading-[52px]')
  const noStore = (noPrices === 'held' && !busy) || (noPrices && !products)
  // What was asked of the store is answered beside the button, wherever the page is scrolled to.
  const notes = (
    <>
      {waiting ? <Alert variant="info">{t(byStore('waiting'))}</Alert> : null}
      {note && note !== 'nothing' ? <Alert variant="error">{t(NOTES[note])}</Alert> : null}
    </>
  )
  // On a small phone the button alone stays, and the plans scroll with the page.
  const picker = has || noStore ? null : <PlanPicker plans={plans} busy={busy} />
  const then = trialThen(t, record)

  return (
    <Page color={CORAL} circle={CORAL_LIGHT} onClose={close} footer={has ? null : (
      <View className="border-t border-surface-border bg-surface-raised px-5 pt-3" style={{ paddingBottom: Math.max(bottom, 10) }}>
        <View testID="pro-footer" className="w-full max-w-[420px] gap-2.5 self-center">
          {notes}
          {noStore ? (
            <>
              <Alert variant="error">{t(noPrices === 'held' ? 'pro.held' : 'pro.noPrices')}</Alert>
              <Button size="pill" title={t('pro.retry')} onPress={loadPrices} />
            </>
          ) : (
            <>
              {tight ? null : picker}
              <BuyPlan plans={plans} busy={busy} onBuy={(id) => buy(id)} />
            </>
          )}
        </View>
      </View>
    )}>
      <View className="pl-5 pr-14" style={{ paddingTop: top }}>
        {preview
          ? <Headline scenes={scenes} texts={headlines} className={size} />
          : <AppText variant="display" headingLevel={1} className={size} style={{ color: INK }}>{t(has ? 'pro.name' : 'pro.headline')}</AppText>}
      </View>
      {preview ? <Preview scenes={scenes} /> : short ? <View className="grow pt-4" /> : <Mascot pose="mascotFlex" behind={BEHIND} />}
      <View className="gap-3 rounded-t-[34px] bg-surface-raised px-5 pb-2 pt-5" style={has ? { paddingBottom: Math.max(bottom, 8) } : undefined}>
        {has ? (
          <>
            {notes}
            <View>
              <AppText variant="heading" className="text-center">{proLine(t, record)}</AppText>
              {then ? <AppText variant="body" className="text-center">{then}</AppText> : null}
            </View>
            <View className="pb-2.5"><CompareTable sent={sent} /></View>
            {subscribed(record) ? (
              <View className="gap-1">
                <ManageSubscription record={record} onManage={manage} />
                {selling && !storeElsewhere(record) ? <TextLink title={t('pro.instead')} onPress={() => setOnceInstead(true)} /> : null}
              </View>
            ) : stillBilled(record) ? (
              <View className="gap-1">
                <AppText variant="bodySemibold" className="text-center">{t('pro.stillSubscribed')}</AppText>
                <ManageSubscription record={record} onManage={manage} />
              </View>
            ) : null}
          </>
        ) : (
          <>
            <PartList parts={partsOf(sent, from)} sent={sent} />
            <View>
              <AppText variant="body" color="secondary">{t('pro.freeBasics')}</AppText>
              <View className="-ml-2 flex-row"><TextLink title={t('pro.compare')} onPress={() => setComparing(true)} /></View>
            </View>
            {tight ? picker : null}
          </>
        )}
        {note === 'nothing' ? <Alert variant="info">{t(byStore('nothing'))}</Alert> : null}
        <View className="flex-row flex-wrap items-center justify-center gap-x-2">
          <TextLink title={t('pro.restore')} onPress={restore} disabled={!!busy} busy={busy === 'restore'} />
          {/* The two that are read wrap together, so neither is left alone on a line. */}
          <View className="flex-row gap-x-2">
            <TextLink title={t('pro.terms')} href={TERMS_URL} onPress={openPage(TERMS_URL)} />
            <TextLink title={t('pro.privacy')} href={PRIVACY_URL} onPress={openPage(PRIVACY_URL)} />
          </View>
        </View>
      </View>
      <Sheet open={comparing} onClose={() => setComparing(false)} labelledBy="pro-compare-title">
        <SheetHead titleId="pro-compare-title" title={t('pro.compare')} onClose={() => setComparing(false)} />
        <View className="px-5 pt-1"><CompareTable sent={sent} /></View>
      </Sheet>
      <ConfirmSheet
        open={!!again && selling}
        title={t('pro.againTitle')}
        message={t(byStore('againText'))}
        confirmLabel={t('pro.againConfirm')}
        onConfirm={() => { const id = again; setAgain(null); if (id) buy(id, true) }}
        onCancel={() => setAgain(null)}
      />
    </Page>
  )
}
