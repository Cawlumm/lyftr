import { useEffect, useId, useState } from 'react'
import { AppState, View } from 'react-native'
import { restAlertOfferAfter, useTranslation } from '@lyftr/shared'
import { noteAsked } from '../../lib/asked'
import { useWorkoutSession } from '../../lib/lyftr'
import { restAlertOfferNow, restAlertPhone, useRestAlert } from '../../lib/restAlert'
import { Button } from '../ui/Button'
import { Sheet, SheetHead } from '../ui/Sheet'
import { AppText } from '../ui/Typography'

// The second and last offer of the buzz at the end of a rest: at the first rest that runs with
// the app in front, for someone who said "Not now" at the end of setup or set up before that page
// existed. It is counted as made the moment it shows, so closing it any way is an answer and it
// never comes back. Only "Turn on" puts the system's question.
export function RestBuzzOffer() {
  const { t } = useTranslation()
  const resting = useWorkoutSession((s) => s.restEndsAt != null)
  const known = useRestAlert((s) => s.offerKnown)
  const [open, setOpen] = useState(false)
  // The sheet is not mounted for the many who are never asked.
  const [asked, setAsked] = useState(false)
  const titleId = useId()

  useEffect(() => {
    if (!resting || !known) return
    let live = true
    const look = () => {
      if (AppState.currentState !== 'active') return
      void restAlertOfferNow('first_rest').then((due) => {
        if (!live || !due) return
        void useRestAlert.getState().setOffer(restAlertOfferAfter('first_rest', 'not_now'))
        noteAsked()
        setAsked(true)
        setOpen(true)
      })
    }
    look()
    // A rest that began a moment before the app counted as in front (a link opened it) is offered
    // when it does.
    const sub = AppState.addEventListener('change', look)
    return () => {
      live = false
      sub.remove()
    }
  }, [resting, known])

  const close = () => setOpen(false)
  if (!asked) return null
  return (
    <Sheet open={open} onClose={close} haptic="selection" labelledBy={titleId} width="sm">
      <SheetHead title={t('workouts.rest.buzz.title')} titleId={titleId} />
      <View testID="rest-buzz-offer" className="gap-3 px-[22px] pb-2">
        <AppText color="secondary">{t('workouts.rest.buzz.subtitle')}</AppText>
        <Button title={t('workouts.rest.buzz.turnOn')} onPress={() => { close(); void restAlertPhone.ask() }} />
        <Button title={t('workouts.rest.buzz.notNow')} variant="secondary" onPress={close} />
      </View>
    </Sheet>
  )
}
