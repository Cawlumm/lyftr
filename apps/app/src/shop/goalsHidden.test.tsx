// The first store version has no goal plans: with their door shut, as a release build has it, no word,
// picture, row, way in or reminder of them is left. Once src/shop/goals.ts opens the door this goes.
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
// The real door, read as a release build reads it.
jest.mock('./goals', () => {
  const g = globalThis as { __DEV__?: boolean }
  g.__DEV__ = false
  try { return jest.requireActual('./goals') } finally { g.__DEV__ = true }
})
let mockFrom: string | undefined
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ from: mockFrom }),
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn(), canGoBack: () => true },
  Redirect: () => null,
  useFocusEffect: (run: () => void) => jest.requireActual('react').useEffect(run, [run]),
}))
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})
jest.mock('../lib/notifications', () => ({ phoneNotifications: { supported: () => true, cancel: jest.fn(async () => {}), dismiss: jest.fn(async () => {}), schedule: jest.fn() } }))
jest.mock('../lib/lyftr', () => {
  const { create } = jest.requireActual('zustand')
  return {
    client: { programAPI: { list: jest.fn(async () => []) } },
    useAuthStore: create(() => ({ user: { id: 7 } })),
    useServerInfo: () => null,
    useServerStore: create(() => ({ serverUrl: 'phone' })),
    useSettingsStore: create(() => ({ settings: { weight_unit: 'kg' } })),
    useThemeStore: create(() => ({ mode: 'light', toggle: () => {}, setMode: () => {} })),
  }
})

import AsyncStorage from '@react-native-async-storage/async-storage'
import { i18n } from '@lyftr/shared'
import en from '../../../../packages/shared/src/i18n/locales/en.json'
import es from '../../../../packages/shared/src/i18n/locales/es.json'
import phoneEn from '../../../../packages/shared/src/i18n/locales/phoneWords/en.json'
import phoneEs from '../../../../packages/shared/src/i18n/locales/phoneWords/es.json'
import { HowItWorks } from '../components/onboarding/HowItWorks'
import { Done } from '../components/pro/Done'
import { ProScreen } from '../components/pro/ProScreen'
import { goalProSeen } from '../lib/asked'
import { phoneNotifications } from '../lib/notifications'
import { offenders, sourcesIn } from '../testing/sourceScan'
import { FAKE_DELAY } from './fake'
import { goals, ReminderRow, useFinishPopup, useHomeGear, useHomeGoal, useReminders } from './goals'
import { setTrySettings, TRY_LIMITS } from './trySettings'

const phone = phoneNotifications as jest.Mocked<typeof phoneNotifications>

type Words = { [key: string]: string | Words }
const flat = (words: Words, at = ''): [string, string][] =>
  Object.entries(words).flatMap(([key, value]) => (typeof value === 'string' ? [[at + key, value] as [string, string]] : flat(value, `${at}${key}.`)))
const all = (...words: object[]) => words.flatMap((w) => flat(w as Words))

// The words that are about goal plans. Everything under `goals` is; these stand elsewhere.
const OF_GOALS = /^(goals\.|try\.|pro\.(rows|says|headlines|preview\.names)\.goals$|pro\.(backToClimb|oneWeek)$|onboarding\.how\.fromGoals$)/
const NAMES = /goal plans?|first pull-up|step by step|push-ups|\bthe climb\b|planes? (con meta|por objetivo)|dominada(?!s\b)|paso a paso|flexiones|la subida/i

beforeEach(async () => {
  FAKE_DELAY.ms = 0
  mockFrom = undefined
  jest.clearAllMocks()
  await AsyncStorage.clear()
  await setTrySettings({ limits: TRY_LIMITS })
})
afterAll(() => i18n.changeLanguage('en'))

it('has the door shut, and nothing behind any of its ways in', async () => {
  expect(goals).toBeNull()
  expect(ReminderRow()).toBeNull()
  const { result } = await renderHook(() => [useHomeGoal({ dayOff: true, busy: false }), useFinishPopup({} as never, () => {}).sheet, useHomeGear()] as const)
  expect(result.current).toEqual([{ strip: null, takeover: null }, null, []])
})

it.each([['en', [en, phoneEn]], ['es', [es, phoneEs]]] as const)('names them nowhere in the words of the other screens (%s)', (_, words) => {
  expect(all(...words).filter(([key, text]) => !OF_GOALS.test(key) && NAMES.test(text)).map(([key]) => key).filter((key) => !key.startsWith('howToLines.'))).toEqual([])
})

it('asks for their words only where the door is asked too', () => {
  const inside = new Set([...sourcesIn('src/components/goals'), ...sourcesIn('src/components/try')])
  const users = offenders([/['"`]goals\./, /headlines\.goals|backToClimb|fromGoals|(rows|says|names)\.goals/], inside)
  // Drawn below, in both languages. What the Pro page says of them goes by the list of parts.
  expect(users.sort()).toEqual(['src/components/onboarding/numbersFrom.ts', 'src/components/pro/Done.tsx'])
  // No screen outside them leads there.
  expect(offenders([/['"`]\/goal(-start|-session|-things)?\b/], inside)).toEqual([])
})

const wordsOf = (keys: RegExp, ...words: object[]) => all(...words).filter(([key]) => keys.test(key)).map(([, text]) => text).filter((text) => !text.includes('{{'))
const drawn = () => JSON.stringify(screen.toJSON())

describe.each([['en', en, phoneEn], ['es', es, phoneEs]] as const)('in %s', (language, words, phoneWords) => {
  beforeEach(() => i18n.changeLanguage(language))
  const clean = () => {
    const page = drawn()
    expect(page).not.toMatch(NAMES)
    for (const text of wordsOf(/^pro\.(rows|says|headlines|preview\.names)\.goals$|^pro\.(backToClimb)$|fromGoals$/, words, phoneWords)) expect(page).not.toContain(JSON.stringify(text).slice(1, -1))
  }

  it.each([undefined, 'limit', 'goal'])('the Pro page sells everything else (from %s)', async (from) => {
    mockFrom = from
    await render(<ProScreen />)
    await screen.findByTestId('buy')
    await act(async () => {})
    expect(screen.getByTestId('pro-scene-week', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByTestId('pro-part-more')).toBeTruthy()
    expect(screen.queryByTestId('pro-scene-goals', { includeHiddenElements: true })).toBeNull()
    clean()
    await fireEvent.press(screen.getByText(words.pro.compare))
    for (const row of ['programs', 'week', 'charts']) expect(screen.getByTestId(`pro.rows.${row}`)).toBeTruthy()
    expect(screen.queryByTestId('pro.rows.goals')).toBeNull()
    clean()
    expect(goalProSeen()).toBe(false)
  })

  it('nor do the page after buying and How it works', async () => {
    const view = await render(<Done how="on" stillSubscribed={false} program={null} limited failed={false} onManage={() => {}} onClose={() => {}} />)
    clean()
    await view.unmount()
    await render(<HowItWorks />)
    expect(screen.getByText(phoneWords.onboarding.how.fromSets)).toBeTruthy()
    clean()
  })
})

describe('a reminder set by an earlier build', () => {
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 5)) })

  it('is taken off, and what was kept of the goal stays', async () => {
    await AsyncStorage.setItem('lyftr_goals:7@phone', '{"remind":true}')
    await renderHook(() => useReminders(true, true))
    await settle()
    expect(phone.cancel.mock.calls).toEqual([['lyftr.goal-reminder'], ['lyftr.goal-reminder-again']])
    expect(phone.dismiss.mock.calls).toEqual([['lyftr.goal-reminder'], ['lyftr.goal-reminder-again']])
    expect(phone.schedule).not.toHaveBeenCalled()
    expect(await AsyncStorage.getItem('lyftr_goals:7@phone')).toBe('{"remind":true}')
  })

  it('also signed out, and nothing is asked of a phone that never had one', async () => {
    await renderHook(() => useReminders(undefined, false))
    await settle()
    expect(phone.cancel).not.toHaveBeenCalled()
    await AsyncStorage.setItem('lyftr_goals:7@phone', '{}')
    await renderHook(() => useReminders(undefined, false))
    await settle()
    expect(phone.cancel).toHaveBeenCalledTimes(2)
  })
})
