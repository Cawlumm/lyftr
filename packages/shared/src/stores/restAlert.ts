import { create } from 'zustand'
import { StorageAdapter } from '../storage'

// What the phone does when a rest ends with the app not in front, and whether the person has
// been offered it. Device-level, like the theme: it is this phone that buzzes.
const MODE_KEY = 'lyftr_rest_alert'
const OFFER_KEY = 'lyftr_rest_alert_offer'

/** Vibrate without a sound (the default), vibrate with the phone's sound, or nothing. */
export type RestAlertMode = 'vibrate' | 'sound' | 'off'
export const REST_ALERT_MODES: readonly RestAlertMode[] = ['vibrate', 'sound', 'off']
export const DEFAULT_REST_ALERT: RestAlertMode = 'vibrate'

/** How far the offers have gone: none made, "Not now" at the end of setup, or no more offers. */
export type RestAlertOffer = 'none' | 'declined' | 'closed'
/** What the system says about alerts from this app. */
export type AlertPermission = 'undetermined' | 'granted' | 'denied'

const isMode = (v: string | null): v is RestAlertMode => (REST_ALERT_MODES as readonly (string | null)[]).includes(v)
const isOffer = (v: string | null): v is RestAlertOffer => v === 'none' || v === 'declined' || v === 'closed'

// Whether the app asks "Feel a buzz when your rest is over?" here. Twice at most: on its own page
// at the end of setup, and once more at the first rest after a "Not now" there. Someone who set up
// before the page existed meets it at their first rest. Never once the system's own question has
// been answered, and never where there is no alert to turn on.
// Nor to someone who has chosen "Off": the answer is known, and "Turn on" would spend the system's
// one question on an alert that stays off.
// The permission may be there already (given to something else, or by default on an older
// Android): that is no choice of this alert, so someone who never chose is still offered it.
export function restAlertOfferDue(place: 'setup' | 'first_rest', now: { supported: boolean; permission: AlertPermission; offer: RestAlertOffer; mode?: RestAlertMode; chosen?: boolean }): boolean {
  if (!now.supported || now.permission === 'denied' || now.mode === 'off') return false
  if (now.permission === 'granted' && now.chosen) return false
  return place === 'setup' ? now.offer === 'none' : now.offer !== 'closed'
}

// Where an answer leaves the offers. "Turn on" is followed by the system's question, whose answer
// is final either way; "Not now" at setup leaves the one at the first rest; that one is the last.
export function restAlertOfferAfter(place: 'setup' | 'first_rest', answer: 'turn_on' | 'not_now'): RestAlertOffer {
  return place === 'setup' && answer === 'not_now' ? 'declined' : 'closed'
}

/** What the phone is to do: nothing until the person has chosen. */
export const restAlertInForce = (s: { mode: RestAlertMode; chosen: boolean }): RestAlertMode => (s.chosen ? s.mode : 'off')

export interface RestAlertStore {
  mode: RestAlertMode
  /** The person turned the alert on, or picked in Settings. No alert goes off before that. */
  chosen: boolean
  offer: RestAlertOffer
  /** The choice is the person's: read from the phone, or made just now. False after a read that
   *  failed: the default then stands on screen, but nothing is told that it was chosen. */
  modeKnown: boolean
  /** The same for the offers: after a read that failed none is made, since one may be over. */
  offerKnown: boolean
  isHydrated: boolean
  hydrate: () => Promise<void>
  setMode: (mode: RestAlertMode) => Promise<void>
  setOffer: (offer: RestAlertOffer) => Promise<void>
}

// Kept where nothing was chosen, so that the look at earlier use is taken once only: a permission
// given later, to something else, must not pass for this choice.
const UNCHOSEN = 'unchosen'

/** `usedBefore`: whether this phone had the alert before choices were kept. */
export function createRestAlertStore(storage: StorageAdapter, usedBefore?: () => Promise<boolean>) {
  return create<RestAlertStore>((set) => ({
    mode: DEFAULT_REST_ALERT,
    offer: 'none',
    chosen: false,
    modeKnown: false,
    offerKnown: false,
    isHydrated: false,
    hydrate: async () => {
      const read = (key: string) => storage.get(key).then((value) => ({ ok: true, value }), () => ({ ok: false, value: null }))
      const [kept, offer] = await Promise.all([read(MODE_KEY), read(OFFER_KEY)])
      let mode = kept
      if (kept.ok && kept.value === null && usedBefore) {
        const used = await usedBefore().then((value) => ({ ok: true, value }), () => ({ ok: false, value: false }))
        if (used.ok) {
          mode = { ok: true, value: used.value ? DEFAULT_REST_ALERT : UNCHOSEN }
          await storage.set(MODE_KEY, mode.value!).catch(() => undefined)
        } else mode = { ok: false, value: null }
      }
      // Each value by itself: one set before this finished stands, and one that could not be read
      // stays unknown. A stored value this version does not know is "nothing chosen".
      set((state) => ({
        ...(!state.modeKnown && mode.ok && { mode: isMode(mode.value) ? mode.value : DEFAULT_REST_ALERT, chosen: isMode(mode.value), modeKnown: true }),
        ...(!state.offerKnown && offer.ok && { offer: isOffer(offer.value) ? offer.value : 'none', offerKnown: true }),
        isHydrated: true,
      }))
    },
    setMode: async (mode) => {
      // Apply first: a storage failure costs the choice surviving a restart, not the tap.
      set({ mode, chosen: true, modeKnown: true })
      await storage.set(MODE_KEY, mode).catch(() => undefined)
    },
    setOffer: async (offer) => {
      set({ offer, offerKnown: true })
      await storage.set(OFFER_KEY, offer).catch(() => undefined)
    },
  }))
}
