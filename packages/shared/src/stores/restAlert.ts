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
export function restAlertOfferDue(place: 'setup' | 'first_rest', now: { supported: boolean; permission: AlertPermission; offer: RestAlertOffer; mode?: RestAlertMode }): boolean {
  if (!now.supported || now.permission !== 'undetermined' || now.mode === 'off') return false
  return place === 'setup' ? now.offer === 'none' : now.offer !== 'closed'
}

// Where an answer leaves the offers. "Turn on" is followed by the system's question, whose answer
// is final either way; "Not now" at setup leaves the one at the first rest; that one is the last.
export function restAlertOfferAfter(place: 'setup' | 'first_rest', answer: 'turn_on' | 'not_now'): RestAlertOffer {
  return place === 'setup' && answer === 'not_now' ? 'declined' : 'closed'
}

export interface RestAlertStore {
  mode: RestAlertMode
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

export function createRestAlertStore(storage: StorageAdapter) {
  return create<RestAlertStore>((set) => ({
    mode: DEFAULT_REST_ALERT,
    offer: 'none',
    modeKnown: false,
    offerKnown: false,
    isHydrated: false,
    hydrate: async () => {
      const read = (key: string) => storage.get(key).then((value) => ({ ok: true, value }), () => ({ ok: false, value: null }))
      const [mode, offer] = await Promise.all([read(MODE_KEY), read(OFFER_KEY)])
      // Each value by itself: one set before this finished stands, and one that could not be read
      // stays unknown. A stored value this version does not know is "nothing chosen".
      set((state) => ({
        ...(!state.modeKnown && mode.ok && { mode: isMode(mode.value) ? mode.value : DEFAULT_REST_ALERT, modeKnown: true }),
        ...(!state.offerKnown && offer.ok && { offer: isOffer(offer.value) ? offer.value : 'none', offerKnown: true }),
        isHydrated: true,
      }))
    },
    setMode: async (mode) => {
      // Apply first: a storage failure costs the choice surviving a restart, not the tap.
      set({ mode, modeKnown: true })
      await storage.set(MODE_KEY, mode).catch(() => undefined)
    },
    setOffer: async (offer) => {
      set({ offer, offerKnown: true })
      await storage.set(OFFER_KEY, offer).catch(() => undefined)
    },
  }))
}
