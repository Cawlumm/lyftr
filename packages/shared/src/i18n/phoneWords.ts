import type { i18n as I18n } from 'i18next'
import type { Language } from './index'
import en from './locales/phoneWords/en.json'
import es from './locales/phoneWords/es.json'

// The words only the phone way says (docs/guides/phone.md). Metro takes phoneWords.web.ts on the
// web, which has no such way and no room in its bundle for them.
const words: Record<Language, object> = { en, es }

export function addPhoneWords(i18n: I18n) {
  for (const [code, more] of Object.entries(words)) i18n.addResourceBundle(code, 'translation', more, true)
}
