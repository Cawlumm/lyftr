import { i18n } from '@lyftr/shared'
import { dayRange } from './dayRange'

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 28, 12) })
  await i18n.changeLanguage('en')
})
afterEach(async () => { jest.useRealTimers(); await i18n.changeLanguage('en') })

it.each([
  ['2026-12-15', '2026-12-21', 'December 15 to 21'],
  ['2026-11-29', '2026-12-05', 'November 29 to December 5'],
  ['2025-12-29', '2026-01-04', 'Dec 29, 2025 to Jan 4, 2026'],
  ['2025-12-01', '2025-12-07', 'December 1 to 7, 2025'],
])('%s to %s', (from, to, said) => expect(dayRange(from, to)).toBe(said))

it('in Spanish', async () => {
  await i18n.changeLanguage('es')
  expect(dayRange('2026-12-15', '2026-12-21')).toBe('15 al 21 de diciembre')
})
