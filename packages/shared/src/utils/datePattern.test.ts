import { format } from 'date-fns/format'
import { es as dateFnsEs } from 'date-fns/locale/es'
import en from '../i18n/locales/en.json'
import es from '../i18n/locales/es.json'
import { formatPattern } from './datePattern'

// Every month, every weekday, both halves of the day.
const DATES = Array.from({ length: 24 }, (_, i) => new Date(2025 + (i % 3), i % 12, 1 + i, i, (i * 7) % 60))

it.each([['en', en, undefined], ['es', es, dateFnsEs]] as const)('draws every named pattern as date-fns did, in %s', (language, catalog, locale) => {
  for (const pattern of Object.values(catalog.common.dateFormat)) {
    for (const d of DATES) expect([pattern, formatPattern(d, pattern, language)]).toEqual([pattern, format(d, pattern, { locale })])
  }
})

it('refuses a date that is none', () => {
  expect(() => formatPattern(new Date(Number.NaN), 'd', 'en')).toThrow(RangeError)
})
