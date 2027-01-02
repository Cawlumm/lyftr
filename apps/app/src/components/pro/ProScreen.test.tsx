import { Platform } from 'react-native'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
let mockFrom: string | undefined
let mockReduced = false
let mockShopId: string | undefined
jest.mock('../../lib/phoneAccount', () => ({ phoneAccount: { use: Object.assign((pick: (s: object) => unknown) => pick({ grant: mockShopId ? { shop_id: mockShopId } : null, session: 'in' }), { getState: () => ({ grant: mockShopId ? { shop_id: mockShopId } : null, session: 'in' }) }) } }))
const mockTiming = jest.fn()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  return {
    ...actual,
    __esModule: true,
    default: actual.default,
    withTiming: (to: number, config?: object) => {
      mockTiming(to, config)
      return actual.withTiming(to, config)
    },
  }
})
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: mockReduced, duration: () => 0 }) }))
// Fit my week itself has its own tests; here only that there is one.
let mockFit: object | null = {}
const mockClimb = { ClimbPreview: () => null }
let mockGoals: object | null = mockClimb
jest.mock('../../shop/fit', () => ({ get fit() { return mockFit } }))
jest.mock('../../shop/goals', () => ({ get goals() { return mockGoals } }))
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ from: mockFrom }),
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn(), canGoBack: () => true },
  Redirect: ({ href }: { href: string }) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Text } = require('react-native')
    return <Text>{`redirect:${href}`}</Text>
  },
  useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]),
}))
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})
jest.mock('../../lib/lyftr', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand')
  return {
    client: { programAPI: { list: jest.fn() } },
    useAuthStore: create(() => ({ user: { id: 7 } })),
    useServerInfo: () => null,
    useServerStore: create(() => ({ serverUrl: 'phone' })),
    useSettingsStore: create(() => ({ settings: { weight_unit: 'lbs' } })),
    useThemeStore: create(() => ({ mode: 'light', toggle: () => {}, setMode: () => {} })),
  }
})

import AsyncStorage from '@react-native-async-storage/async-storage'
import { router } from 'expo-router'
import { client, useAuthStore, useServerStore } from '../../lib/lyftr'
import { usePrices, useShop } from '../../shop'
import { FAKE_DELAY, resetFake, setFake } from '../../shop/fake'
import { resetTrySettings, TRY_LIMITS, setTrySettings } from '../../shop/trySettings'
import { PRO_MOTION } from '../../theme/lyftrMotion'
import { addDays, formatDayInYear, i18n, todayStr } from '@lyftr/shared'
import en from '@lyftr/shared/src/i18n/locales/en.json'
import es from '@lyftr/shared/src/i18n/locales/es.json'
import { CompareTable } from './CompareTable'
import { ProScreen } from './ProScreen'
import { StoreError } from '../../shop'
import { fakeShop } from '../../shop/fake'
import { useClosed } from '../../shop/closed'

const list = client.programAPI.list as jest.Mock

beforeEach(async () => {
  FAKE_DELAY.ms = 0
  mockFrom = undefined
  mockReduced = false
  mockFit = {}
  mockGoals = mockClimb
  jest.clearAllMocks()
  list.mockResolvedValue([])
  await AsyncStorage.clear()
  await resetFake()
  // The free week has its own tests; the others are about the plain prices.
  await setFake({ trial: false })
  await resetTrySettings()
  // No hosted account here to say a limit, so the try page does.
  await setTrySettings({ limits: TRY_LIMITS })
  useClosed.setState({ closed: false })
  useShop.setState({ owner: null, kept: null, waiting: false })
  usePrices.setState({ owner: null, products: null })
})

const show = async () => {
  await render(<ProScreen />)
  await screen.findByText('$29.99 a year')
}

// The size in px a text is set at by its classes.
const size = (text: string) => Number(/text-\[(\d+)px\]/.exec(screen.getByText(text).props.className)?.[1])
// What a screen reader has as the page's heading: the one it opened with.
const HEADLINE = 'Your week changes. So does your plan.'
const heading = () => screen.getByRole('header', { name: /./ }).props.accessibilityLabel
const hidden = { includeHiddenElements: true }
const dot = (scene: string) => screen.queryByTestId(`pro-dot-${scene}`)
const radio = (id: string) => screen.getByTestId(id)
const compare = () => fireEvent.press(screen.getByText('Compare Free and Pro'))
// What the picked price's button is for: pick it, then buy.
const buyOnce = async () => {
  await fireEvent.press(radio('pro_once'))
  await fireEvent.press(screen.getByTestId('buy'))
}
const roomFor = (height: number) => fireEvent(screen.getByTestId('pro-preview-room'), 'layout', { nativeEvent: { layout: { height, width: 390, x: 0, y: 0 } } })

it('has the three prices in one group with yearly picked, and one button that says all of the price', async () => {
  await show()
  expect(heading()).toBe(HEADLINE)
  for (const text of ['Yearly', '$29.99', 'Monthly', '$4.99', 'Once', '$74.99', 'Renews every year until you cancel.', 'Restore purchase', 'Terms', 'Privacy']) {
    expect(screen.getByText(text)).toBeTruthy()
  }
  expect(screen.getByLabelText('Plan').props.accessibilityRole).toBe('radiogroup')
  expect(['pro_yearly', 'pro_monthly', 'pro_once'].map((id) => radio(id).props.accessibilityState.checked)).toEqual([true, false, false])
  expect(radio('pro_yearly').props.accessibilityLabel).toBe('Yearly, $29.99')
  expect(screen.getByTestId('buy').props.accessibilityLabel).toBe('$29.99 a year. Renews every year until you cancel.')
  expect(size('$29.99 a year')).toBeGreaterThan(size('$29.99'))
})

it.each([
  ['pro_monthly', '$4.99 a month', 'Renews every month until you cancel.'],
  ['pro_once', '$74.99 once', 'Pay once. It never renews.'],
])('picking %s buys nothing yet; the button and the line under it say what it costs', async (id, line, after) => {
  const buy = jest.spyOn(fakeShop, 'buy').mockResolvedValue({ outcome: 'cancelled' })
  await show()
  await fireEvent.press(radio(id))
  expect(buy).not.toHaveBeenCalled()
  expect(radio(id).props.accessibilityState.checked).toBe(true)
  expect(radio('pro_yearly').props.accessibilityState.checked).toBe(false)
  expect(within(screen.getByTestId('buy')).getByText(line)).toBeTruthy()
  expect(screen.getByText(after)).toBeTruthy()
  await fireEvent.press(screen.getByTestId('buy'))
  expect(buy).toHaveBeenCalledWith(id)
  jest.restoreAllMocks()
})

it('sells what the store has when it has no yearly price', async () => {
  jest.spyOn(fakeShop, 'products').mockResolvedValue([{ id: 'pro_monthly', price: 'R$ 149,90' }, { id: 'pro_once', price: 'R$ 749,90' }])
  await render(<ProScreen />)
  expect(await screen.findByText('R$ 149,90 a month')).toBeTruthy()
  expect(radio('pro_monthly').props.accessibilityState.checked).toBe(true)
  jest.restoreAllMocks()
})

it('says each row of the table as one sentence, in a sheet of its own', async () => {
  await show()
  expect(screen.queryByTestId('pro.rows.goals')).toBeNull()
  await compare()
  for (const said of [
    'Change this week, Fewer days, less time, or what your gym has. Free: First 2. Pro: Always.',
    'Suggested weights. Free: First 3. Pro: Always.',
    'Charts. Free: 3 months. Pro: All.',
    'Sets for each muscle. Free: This week. Pro: All.',
    'Goal plans. Free: First week. Pro: Always.',
    'Programs. Free: 3. Pro: No limit.',
    'Your own exercises. Free: 7. Pro: No limit.',
    'Barcode scans. Free: 3 a day. Pro: No limit.',
  ]) expect(screen.getByLabelText(said)).toBeTruthy()
})

it('says the numbers that were sent in Spanish too', async () => {
  await i18n.changeLanguage('es')
  try {
    await render(<CompareTable sent={{ changed_weeks: 1, scans_a_day: 5 }} />)
    expect(screen.getByLabelText(/^Cambiar esta semana, .* Gratis: La primera\. Pro: Siempre\.$/)).toBeTruthy()
    expect(screen.getByLabelText('Códigos de barras. Gratis: 5 al día. Pro: Sin límite.')).toBeTruthy()
    expect(screen.queryByTestId('pro.rows.charts')).toBeNull()
  } finally { await i18n.changeLanguage('en') }
})

it('says what is free for everybody above the table, not as a row of it', async () => {
  await show()
  await compare()
  expect(screen.getAllByText('Workouts and food log are always free.').length).toBe(2)
  expect(screen.queryByTestId('pro.rows.basics')).toBeNull()
})

it('leaves out what has no limit: its row would say nothing', async () => {
  const { programs: _p, exercises: _e, ...rest } = TRY_LIMITS
  await setTrySettings({ limits: rest })
  await show()
  expect(screen.getByText('Free: 3 scans a day')).toBeTruthy()
  await compare()
  expect(screen.queryByTestId('pro.rows.programs')).toBeNull()
  expect(screen.getByTestId('pro.rows.scans')).toBeTruthy()
})

it('has a line for each part, with what of it is free', async () => {
  await show()
  for (const [says, free] of [
    ['Change your plan in a busy week', 'Free: your first 2 changes'],
    ['Know when to add weight', 'Free: 3 suggestions'],
    ['See every chart, as far back as you like', 'Free: last 3 months'],
    ['Sets for each muscle, any month', 'Free: this week'],
    ['No limits on what you add or scan', 'Free: 3 programs, 7 exercises, 3 scans a day'],
  ]) {
    expect(screen.getByText(says)).toBeTruthy()
    expect(screen.getByText(free)).toBeTruthy()
  }
})

it.each([[844, true], [568, false]])('at %d px of height the plans stay with the button: %s', async (height, stay) => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const dimensions = jest.spyOn(require('react-native/Libraries/Utilities/useWindowDimensions'), 'default').mockReturnValue({ width: 320, height, scale: 2, fontScale: 1 })
  await show()
  const footer = within(screen.getByTestId('pro-footer'))
  expect(footer.getByTestId('buy')).toBeTruthy()
  expect(!!footer.queryByTestId('pro_yearly')).toBe(stay)
  expect(screen.getByTestId('pro_yearly')).toBeTruthy()
  dimensions.mockRestore()
})

// He is there only where there is room for him and the phone both.
it.each([[100, false, false], [180, true, false], [260, true, true]])('with %d px left the preview is there: %s, and the mascot: %s', async (height, there, him) => {
  await show()
  await roomFor(height)
  expect(!!screen.queryByTestId('pro-preview', hidden)).toBe(there)
  expect(!!screen.queryByTestId('pro-preview-mascot', hidden)).toBe(him)
})

it('says the preview as one sentence, and nothing that is on it', async () => {
  await show()
  await roomFor(300)
  expect(screen.getByLabelText('What Pro adds: changing your plan for a week, when to add weight, charts as far back as you like, sets for each muscle, goal plans, no limits.')).toBeTruthy()
  expect(screen.queryByText('Upper body')).toBeNull()
  expect(screen.getByText('Upper body', { includeHiddenElements: true })).toBeTruthy()
})

it('opened from a goal, begins with the goals', async () => {
  mockFrom = 'goal'
  await show()
  expect(heading()).toBe('Your first pull-up, step by step.')
})

it('opened at the limit, has the headline of the limit and not the one of the routines', async () => {
  mockFrom = 'limit'
  await show()
  expect(heading()).toBe('3 programs are free. Pro has no limit.')
  expect(screen.getByTestId('pro-scene-more', hidden)).toBeTruthy()
})

it.each([[700, false], [812, true]])('has Pro: at %d px of height the mascot is there: %s', async (height, there) => {
  await setFake({ holds: { status: 'on', plan: 'once', until: null } })
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const dimensions = jest.spyOn(require('react-native/Libraries/Utilities/useWindowDimensions'), 'default').mockReturnValue({ width: 320, height, scale: 2, fontScale: 1 })
  await render(<ProScreen />)
  await screen.findByText('Pro, bought once')
  expect(!!screen.queryByTestId('pro-mascot', { includeHiddenElements: true })).toBe(there)
  dimensions.mockRestore()
})

it('takes the number of free programs from the service', async () => {
  await setTrySettings({ limits: { ...TRY_LIMITS, programs: 5 } })
  mockFrom = 'limit'
  await show()
  await compare()
  expect(screen.getByLabelText('Programs. Free: 5. Pro: No limit.')).toBeTruthy()
  expect(heading()).toBe('5 programs are free. Pro has no limit.')
  expect(screen.getByText('Free: 5 programs, 7 exercises, 3 scans a day')).toBeTruthy()
})

it.each([
  ['limit', '3 programs are free. Pro has no limit.', 'more'],
  ['exercises', '7 own exercises are free. Pro has no limit.', 'more'],
  ['scans', '3 scans a day are free. Pro has no limit.', 'more'],
  ['chart', 'See how far you have come.', 'charts'],
  ['muscles', 'Sets for each muscle, any month.', 'muscles'],
  ['weights', 'Know when to add weight.', 'weights'],
])('opened from %s, says so first, and has its line first', async (from, said, part) => {
  mockFrom = from
  await show()
  expect(heading()).toBe(said)
  expect(screen.getAllByTestId(/^pro-part-/)[0].props.testID).toBe(`pro-part-${part}`)
})

it('says programs, never routines, and nowhere that a plan adapts', () => {
  for (const words of [en.pro, es.pro]) expect(JSON.stringify(words)).not.toMatch(/routine|rutina|adapt/i)
})

describe('the free week of the yearly plan', () => {
  const THEN = /^Then \$29\.99 a year, from .+\. Cancel at least a day before and you pay nothing\.$/
  const open = async () => { await render(<ProScreen />); await screen.findByTestId('buy') }

  it('is on the button for who can have it, and what it costs after is under it in the size of the text', async () => {
    await setFake({ trial: true })
    await open()
    expect(within(screen.getByTestId('buy')).getByText('Try 7 days free')).toBeTruthy()
    const then = screen.getByText(THEN)
    expect(then).toHaveTextContent(formatDayInYear(addDays(todayStr(), 7)), { exact: false })
    const sizeOf = (view: { props: { className?: string } }) => /text-\[\d+px\]/.exec(view.props.className ?? '')?.[0]
    expect(sizeOf(then)).toBe(sizeOf(screen.getByText('Workouts and food log are always free.')))
    expect(screen.getByTestId('buy').props.accessibilityLabel).toMatch(/^Try 7 days free\. Then \$29\.99 a year/)
  })

  it('is not spoken of for the other plans', async () => {
    await setFake({ trial: true })
    await open()
    await fireEvent.press(radio('pro_monthly'))
    expect(screen.getByText('$4.99 a month')).toBeTruthy()
    expect(screen.queryByText(/days free|pay nothing/)).toBeNull()
  })

  it('is nowhere for who had it before', async () => {
    await open()
    expect(screen.getByText('$29.99 a year')).toBeTruthy()
    expect(screen.queryByText(/days free|pay nothing/)).toBeNull()
  })

  it('takes its days from the store', async () => {
    jest.spyOn(fakeShop, 'products').mockResolvedValue([{ id: 'pro_yearly', price: '€ 9', trialDays: 3 }])
    await open()
    expect(screen.getByText('Try 3 days free')).toBeTruthy()
    expect(screen.getByText(/^Then € 9 a year/)).toBeTruthy()
    jest.restoreAllMocks()
  })

  it('once begun is not promised again, also by the prices that were kept', async () => {
    await setFake({ trial: true })
    await open()
    await fireEvent.press(screen.getByTestId('buy'))
    await screen.findByText('Pro is on!')
    expect(useShop.getState().kept).toMatchObject({ status: 'on', plan: 'yearly', trial: 'runs' })
    expect(usePrices.getState().products!.some((p) => p.trialDays)).toBe(false)
  })

  it.each([['runs', 'Then your plan begins.'], ['cancelled', 'Cancelled. You pay nothing.']] as const)('%s: says until when, and what comes then', async (trial, then) => {
    await setFake({ holds: { status: 'on', plan: 'yearly', until: '2027-01-07', trial } })
    await render(<ProScreen />)
    expect(await screen.findByText(`Free trial until ${formatDayInYear('2027-01-07')}`)).toBeTruthy()
    expect(screen.getByText(then)).toBeTruthy()
    expect(screen.getByText('Manage subscription')).toBeTruthy()
  })
})

it('can be closed before the store has answered, with the prices\' room kept', async () => {
  await setFake({ next: 'silent' })
  FAKE_DELAY.ms = 10_000
  await render(<ProScreen />)
  expect(screen.getByTestId('prices-coming')).toBeTruthy()
  fireEvent.press(screen.getByLabelText('Close'))
  expect(router.back).toHaveBeenCalled()
})

describe('the prices of the last opening', () => {
  const YEARLY = '$29.99 a year'
  const products = (yearly: string) => [{ id: 'pro_yearly' as const, price: yearly }, { id: 'pro_monthly' as const, price: '$4.99' }]
  // An answer the test gives when it wants to.
  const later = () => {
    let say: (yearly: string) => Promise<void> = async () => {}
    jest.spyOn(fakeShop, 'products').mockImplementation(() => new Promise((done) => { say = (yearly) => act(async () => done(products(yearly))) }))
    return (yearly: string) => say(yearly)
  }
  afterEach(() => { jest.restoreAllMocks(); useAuthStore.setState({ user: { id: 7 } } as never) })
  const opened = async () => {
    await show()
    await screen.unmount()
  }

  it('are there at once the second time, while the store is asked again', async () => {
    await opened()
    later()
    await render(<ProScreen />)
    expect(screen.queryByTestId('prices-coming')).toBeNull()
    expect(screen.getByText(YEARLY)).toBeTruthy()
    expect(fakeShop.products).toHaveBeenCalledTimes(1)
  })

  it('give way to a price that changed', async () => {
    await opened()
    const say = later()
    await render(<ProScreen />)
    await say('$34.99')
    expect(screen.getByText('$34.99 a year')).toBeTruthy()
    expect(screen.queryByText(YEARLY)).toBeNull()
  })

  it('stay as they are while a purchase runs, and change after it', async () => {
    await opened()
    const say = later()
    let end: () => void = () => {}
    jest.spyOn(fakeShop, 'buy').mockImplementation(() => new Promise((done) => { end = () => done({ outcome: 'cancelled' }) }))
    await render(<ProScreen />)
    await fireEvent.press(screen.getByTestId('buy'))
    await say('$34.99')
    expect(radio('pro_yearly').props.accessibilityLabel).toBe('Yearly, $29.99')
    await act(async () => end())
    expect(await screen.findByText('$34.99 a year')).toBeTruthy()
  })

  it('stand when the store does not answer the second time', async () => {
    await opened()
    await setFake({ next: 'silent' })
    await render(<ProScreen />)
    await act(async () => { await new Promise((done) => setTimeout(done, 20)) })
    expect(screen.getByText(YEARLY)).toBeTruthy()
    expect(screen.queryByText('The store did not answer. Try again.')).toBeNull()
  })

  it('are nobody else\'s', async () => {
    await opened()
    useAuthStore.setState({ user: { id: 8 } } as never)
    const say = later()
    await render(<ProScreen />)
    expect(screen.getByTestId('prices-coming')).toBeTruthy()
    await say('R$ 149,90')
    expect(screen.getByText('R$ 149,90 a year')).toBeTruthy()
  })

  it('go when the account changes under the page, and the new one\'s come', async () => {
    await show()
    const say = later()
    await act(async () => useAuthStore.setState({ user: { id: 8 } } as never))
    expect(screen.getByTestId('prices-coming')).toBeTruthy()
    await say('R$ 149,90')
    expect(screen.getByText('R$ 149,90 a year')).toBeTruthy()
  })
})

it('has the picked price on its yellow field before anything is measured', async () => {
  await show()
  expect(screen.getByTestId('plan-thumb', hidden)).toHaveStyle({ width: `${100 / 3}%` })
})

it('has the phone and the mascot in the first frame of the second opening', async () => {
  await show()
  await roomFor(300)
  await screen.unmount()
  await render(<ProScreen />)
  expect(screen.getByTestId('pro-preview', hidden)).toBeTruthy()
  expect(screen.getByTestId('pro-preview-mascot', hidden)).toBeTruthy()
})

const buyYearly = () => fireEvent.press(screen.getByTestId('buy'))

it('bought, with no program: says Pro is on, and closes', async () => {
  await show()
  buyYearly()
  expect(await screen.findByText('Pro is on!')).toBeTruthy()
  fireEvent.press(screen.getByText('Continue'))
  expect(router.back).toHaveBeenCalled()
  expect(router.navigate).not.toHaveBeenCalled()
})

it('bought from a goal\'s climb: goes back to it, a week to change or not', async () => {
  list.mockResolvedValue([{ id: 9, days: [{ is_rest_day: false }] }])
  mockFrom = 'goal'
  await show()
  buyYearly()
  fireEvent.press(await screen.findByText('Back to the climb'))
  expect(router.back).toHaveBeenCalled()
  expect(router.navigate).not.toHaveBeenCalled()
})

it.each([
  ['limit', 'Make as many programs as you like.'],
  ['exercises', 'Add as many exercises as you like.'],
  ['scans', 'Scan as many packets as you like.'],
  ['chart', 'Look back as far as you like.'],
  ['muscles', 'See your sets for any month.'],
  ['weights', 'Lyftr keeps telling you when to add weight.'],
])('bought at the limit "%s": says what is open now and goes back there, a week to change or not', async (from, line) => {
  list.mockResolvedValue([{ id: 9, days: [{ is_rest_day: false }] }])
  mockFrom = from
  await show()
  buyYearly()
  expect(await screen.findByText(line)).toBeTruthy()
  expect(screen.queryByText('Fit my week')).toBeNull()
  fireEvent.press(screen.getByText('Continue'))
  expect(router.back).toHaveBeenCalled()
  expect(router.navigate).not.toHaveBeenCalled()
})

it('bought, with a week to change: goes to the program', async () => {
  list.mockResolvedValue([{ id: 4, days: [{ is_rest_day: true }] }, { id: 9, days: [{ is_rest_day: false }] }])
  await show()
  buyYearly()
  fireEvent.press(await screen.findByText('Fit my week'))
  expect(router.back).toHaveBeenCalled()
  expect(router.navigate).toHaveBeenCalledWith('/programs/9')
})

it('bought, with Fit my week off: closes', async () => {
  list.mockResolvedValue([{ id: 9, days: [{ is_rest_day: false }] }])
  await setTrySettings({ fit: false })
  await show()
  buyYearly()
  expect(await screen.findByText('Continue')).toBeTruthy()
})

it('lets the confetti fall once', async () => {
  await show()
  mockTiming.mockClear()
  buyYearly()
  await screen.findByTestId('confetti', { includeHiddenElements: true })
  expect(mockTiming).toHaveBeenCalledWith(1, expect.objectContaining({ duration: PRO_MOTION.confettiMs }))
})

it('moves nothing with reduced motion', async () => {
  mockReduced = true
  await show()
  mockTiming.mockClear()
  buyYearly()
  await screen.findByTestId('confetti', { includeHiddenElements: true })
  expect(mockTiming.mock.calls.filter(([, config]) => ([PRO_MOTION.confettiMs, PRO_MOTION.jump.up] as number[]).includes((config as { duration?: number })?.duration ?? -1))).toEqual([])
})

it('failed: says nothing was charged', async () => {
  await show()
  await setFake({ next: 'fail' })
  buyYearly()
  expect(await screen.findByText('The store did not answer. Nothing was charged. Try again.')).toBeTruthy()
})

it('cancelled: says nothing and stays', async () => {
  await show()
  await setFake({ next: 'cancel' })
  buyYearly()
  await waitFor(() => expect(screen.getByTestId('buy').props.accessibilityState.disabled).toBe(false))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByText('Pro is on!')).toBeNull()
  expect(router.back).not.toHaveBeenCalled()
})

it('waiting: says nothing is charged yet', async () => {
  await show()
  await setFake({ next: 'waiting' })
  buyYearly()
  expect(await screen.findByText('Waiting for approval. Nothing is charged yet.')).toBeTruthy()
})

it('restored, and nothing found', async () => {
  await show()
  fireEvent.press(screen.getByText('Restore purchase'))
  expect(await screen.findByText('No purchase on this Apple Account.')).toBeTruthy()
  await setFake({ restoreFinds: true })
  fireEvent.press(screen.getByText('Restore purchase'))
  expect(await screen.findByText('Pro is back!')).toBeTruthy()
})

it('offers to try again when the prices do not come', async () => {
  await setFake({ next: 'silent' })
  await render(<ProScreen />)
  expect(await screen.findByText('The store did not answer. Try again.')).toBeTruthy()
  await setFake({ next: 'succeed' })
  fireEvent.press(screen.getByText('Try again'))
  expect(await screen.findByText('$29.99 a year')).toBeTruthy()
})

it('buying once while subscribed says the subscription still runs', async () => {
  await setFake({ holds: { status: 'on', plan: 'yearly', until: '2027-03-04' } })
  await render(<ProScreen />)
  fireEvent.press(await screen.findByText('Buy once instead'))
  fireEvent.press(await screen.findByText('$74.99 once'))
  expect(await screen.findByText('Your subscription still runs. Cancel it so you are not billed again.')).toBeTruthy()
})

it('has Pro: says so, shows the table and sells nothing', async () => {
  await setFake({ holds: { status: 'on', plan: 'once', until: null } })
  await render(<ProScreen />)
  expect(await screen.findByText('Pro, bought once')).toBeTruthy()
  expect(screen.getByLabelText('Charts. Free: 3 months. Pro: All.')).toBeTruthy()
  expect(screen.queryByTestId('buy')).toBeNull()
  expect(screen.queryByText('Manage subscription')).toBeNull()
})

it('ended: offers it again', async () => {
  await setFake({ holds: { status: 'ended', until: '2026-01-01' } })
  await show()
  expect(screen.getByTestId('buy')).toBeTruthy()
})

describe('the answers only a real store gives', () => {
  afterEach(() => { jest.restoreAllMocks() })
  const once = async () => { await show(); await buyOnce() }

  it('does not say nothing was charged when it cannot know', async () => {
    jest.spyOn(fakeShop, 'buy').mockRejectedValue(new StoreError('unsure'))
    await once()
    expect(await screen.findByText('The store did not finish. If you were charged, tap Restore purchase.')).toBeTruthy()
  })

  it('says when another account holds the purchase', async () => {
    jest.spyOn(fakeShop, 'restore').mockRejectedValue(new StoreError('elsewhere'))
    await show()
    await fireEvent.press(screen.getByText('Restore purchase'))
    expect(await screen.findByText('This purchase belongs to another Lyftr account. Sign in with that account.')).toBeTruthy()
  })

  it('brings back what the store says is owned already', async () => {
    jest.spyOn(fakeShop, 'buy').mockResolvedValue({ outcome: 'owned' })
    jest.spyOn(fakeShop, 'restore').mockResolvedValue({ status: 'on', plan: 'once', until: null })
    await once()
    expect(await screen.findByText('Pro is back!')).toBeTruthy()
  })

  it('keeps Manage for who bought once and is still billed', async () => {
    jest.spyOn(fakeShop, 'current').mockResolvedValue({ status: 'on', plan: 'once', until: null, renews: true })
    await render(<ProScreen />)
    expect(await screen.findByText('Your subscription still runs. Cancel it so you are not billed again.')).toBeTruthy()
    expect(screen.getByText('Manage subscription')).toBeTruthy()
    expect(screen.queryByText('Buy once instead')).toBeNull()
  })
})

describe('what is said of money', () => {
  afterEach(() => { jest.restoreAllMocks() })
  const CHARGED_NOTHING = 'The store did not answer. Nothing was charged. Try again.'

  it('claims nothing after a restore or a manage that failed', async () => {
    jest.spyOn(fakeShop, 'restore').mockRejectedValue(new Error('offline'))
    await show()
    await fireEvent.press(screen.getByText('Restore purchase'))
    expect(await screen.findByText('The store did not answer. Try again.')).toBeTruthy()
    expect(screen.queryByText(CHARGED_NOTHING)).toBeNull()
  })

  it('claims nothing after Manage failed once Pro was bought', async () => {
    jest.spyOn(fakeShop, 'current').mockResolvedValue({ status: 'on', plan: 'yearly', until: '2027-06-15' })
    jest.spyOn(fakeShop, 'manage').mockRejectedValue(new Error('offline'))
    await render(<ProScreen />)
    await fireEvent.press(await screen.findByText('Manage subscription'))
    expect(await screen.findByText('The store did not answer. Try again.')).toBeTruthy()
    expect(screen.queryByText(CHARGED_NOTHING)).toBeNull()
  })

  it('says nothing was charged after a purchase that surely failed', async () => {
    await setFake({ next: 'succeed' })
    jest.spyOn(fakeShop, 'buy').mockRejectedValue(new Error('refused'))
    await show()
    await buyOnce()
    expect(await screen.findByText(CHARGED_NOTHING)).toBeTruthy()
  })

  it('keeps saying it is unsure while the store has not answered', async () => {
    jest.spyOn(fakeShop, 'buy').mockRejectedValue(new StoreError('unsure'))
    fakeShop.open = async () => [{ shopId: 'x', product: 'pro_once', state: 'unsure', at: Date.now(), since: 0 }]
    mockShopId = 'x'
    await setFake({ trial: false })
    jest.spyOn(fakeShop, 'restore').mockRejectedValue(new Error('offline'))
    await show()
    const unsure = 'The store did not finish. If you were charged, tap Restore purchase.'
    expect(await screen.findByText(unsure)).toBeTruthy()
    await fireEvent.press(screen.getByText('Restore purchase'))
    await waitFor(() => expect(fakeShop.restore).toHaveBeenCalled())
    expect(screen.getByText(unsure)).toBeTruthy()
    delete fakeShop.open
    mockShopId = undefined
  })

  it('says why it cannot sell while another account\'s purchase is open', async () => {
    jest.spyOn(fakeShop, 'products').mockRejectedValue(new StoreError('held'))
    await render(<ProScreen />)
    expect(await screen.findByText(/A purchase by another account on this phone is still open/)).toBeTruthy()
  })
})

describe('a second purchase beside one that waits', () => {
  afterEach(() => { jest.restoreAllMocks() })
  const WARNING = 'A purchase is still waiting for approval. If both are approved, you pay for both.'

  it('asks first, and buys only on a yes', async () => {
    const buy = jest.spyOn(fakeShop, 'buy').mockResolvedValue({ outcome: 'alreadyWaiting' })
    await show()
    await buyOnce()
    expect(await screen.findByText(WARNING)).toBeTruthy()
    expect(buy).toHaveBeenCalledTimes(1)
    buy.mockResolvedValue({ outcome: 'cancelled' })
    await fireEvent.press(screen.getByText('Buy anyway'))
    await waitFor(() => expect(buy).toHaveBeenLastCalledWith('pro_once', { again: true }))
  })
})

it('does not say nothing was charged when the store has it already and then does not answer', async () => {
  jest.spyOn(fakeShop, 'buy').mockResolvedValue({ outcome: 'owned' })
  jest.spyOn(fakeShop, 'restore').mockRejectedValue(new Error('offline'))
  await show()
  await buyYearly()
  expect(await screen.findByText('The store did not finish. If you were charged, tap Restore purchase.')).toBeTruthy()
  expect(screen.queryByText(/Nothing was charged/)).toBeNull()
  jest.restoreAllMocks()
})

it('offers only the once price to a subscriber who wants it instead', async () => {
  jest.spyOn(fakeShop, 'current').mockResolvedValue({ status: 'on', plan: 'yearly', until: '2027-06-15' })
  await render(<ProScreen />)
  await fireEvent.press(await screen.findByText('Buy once instead'))
  expect(await screen.findByText('$74.99 once')).toBeTruthy()
  expect(screen.queryByRole('radio')).toBeNull()
  expect(screen.queryByTestId('pro_yearly')).toBeNull()
  expect(screen.queryByTestId('pro_monthly')).toBeNull()
  expect(screen.queryByText(/until you cancel/)).toBeNull()
  jest.restoreAllMocks()
})

it('tells the store that once was chosen beside the subscription, and only then', async () => {
  const buy = jest.spyOn(fakeShop, 'buy').mockResolvedValue({ outcome: 'cancelled' })
  await show()
  await buyOnce()
  expect(buy).toHaveBeenLastCalledWith('pro_once')
  jest.spyOn(fakeShop, 'current').mockResolvedValue({ status: 'on', plan: 'yearly', until: '2027-06-15' })
  await screen.unmount()
  await render(<ProScreen />)
  await fireEvent.press(await screen.findByText('Buy once instead'))
  await fireEvent.press(await screen.findByText('$74.99 once'))
  expect(buy).toHaveBeenLastCalledWith('pro_once', { instead: true })
  jest.restoreAllMocks()
})

it.each([true, false])('on a server of one\'s own there is no such page: it goes Home and asks the store nothing (a real store: %s)', async (real) => {
  fakeShop.needsAccount = real
  const asked = jest.spyOn(fakeShop, 'products')
  useServerStore.setState({ serverUrl: 'http://own.test' })
  try {
    await render(<ProScreen />)
    expect(screen.getByText('redirect:/')).toBeTruthy()
    expect(screen.queryByText('Restore purchase')).toBeNull()
    expect(asked).not.toHaveBeenCalled()
  } finally {
    asked.mockRestore()
    fakeShop.needsAccount = false
    useServerStore.setState({ serverUrl: 'phone' })
  }
})

describe('a build without the door to a feature', () => {
  const there = () => ['week', 'goals'].filter((row) => screen.queryByTestId(`pro.rows.${row}`))

  it.each<[string, () => void, string[]]>([
    ['with both', () => {}, ['week', 'goals']],
    ['without Fit my week', () => { mockFit = null }, ['goals']],
    ['without the goals', () => { mockGoals = null }, ['week']],
  ])('%s, shows only what is in it', async (_, shut, rows) => {
    shut()
    await show()
    await compare()
    expect(there()).toEqual(rows)
  })

  it('without Fit my week, has no scene and no word of it', async () => {
    mockFit = null
    await show()
    expect(heading()).toBe('Know when to add weight.')
    expect(dot('week')).toBeNull()
    expect(screen.queryByTestId('pro-part-week')).toBeNull()
  })

  it('without the goals, has no scene and no word of them', async () => {
    mockGoals = null
    await show()
    expect(screen.queryByTestId('pro-part-goals')).toBeNull()
    expect(dot('goals')).toBeNull()
  })

  it('with one part only, has no dots', async () => {
    mockGoals = null
    await setTrySettings({ limits: { changed_weeks: 2 } })
    await show()
    expect(dot('week')).toBeNull()
    expect(heading()).toBe(HEADLINE)
  })

  it('with none, has the plain page', async () => {
    mockGoals = mockFit = null
    await setTrySettings({ limits: null })
    await show()
    expect(screen.getByText('Go further\nwith Pro')).toBeTruthy()
    expect(screen.queryByTestId('pro-preview-room')).toBeNull()
  })
})

it.each([[3, true], [null, false]])('bought with a limit of %s: says programs are now without one: %s', async (limit, said) => {
  await setTrySettings({ limits: limit ? { programs: limit } : null })
  await show()
  buyYearly()
  await screen.findByText('Pro is on!')
  expect(!!screen.queryByText('Make as many programs as you like.')).toBe(said)
})

describe('the shop closed by the service', () => {
  afterEach(() => { jest.restoreAllMocks() })
  const CLOSED = 'Pro is not on sale right now.'
  const close = () => act(async () => { useClosed.setState({ closed: true }) })
  const nothingToBuy = () => {
    for (const id of ['buy', 'pro_yearly', 'pro_monthly', 'pro_once']) expect(screen.queryByTestId(id)).toBeNull()
    expect(screen.queryByText(/\$/)).toBeNull()
    expect(screen.queryByText('Buy once instead')).toBeNull()
  }

  it('says so, asks for no prices, and still restores', async () => {
    useClosed.setState({ closed: true })
    const products = jest.spyOn(fakeShop, 'products')
    await render(<ProScreen />)
    expect(await screen.findByText(CLOSED)).toBeTruthy()
    nothingToBuy()
    expect(products).not.toHaveBeenCalled()
    await setFake({ restoreFinds: true })
    await fireEvent.press(screen.getByText('Restore purchase'))
    expect(await screen.findByText('Pro is back!')).toBeTruthy()
  })

  it('while the page is open: the prices go', async () => {
    await show()
    await close()
    expect(await screen.findByText(CLOSED)).toBeTruthy()
    nothingToBuy()
  })

  it('during a purchase: it finishes', async () => {
    await show()
    let end: () => void = () => {}
    const bought = { status: 'on' as const, plan: 'yearly' as const, until: '2027-03-04' }
    jest.spyOn(fakeShop, 'buy').mockImplementation(() => new Promise((done) => { end = () => done({ outcome: 'bought', record: bought }) }))
    await fireEvent.press(screen.getByTestId('buy'))
    await close()
    expect(screen.queryByText(CLOSED)).toBeNull()
    await act(async () => end())
    expect(await screen.findByText('Pro is on!')).toBeTruthy()
  })

  it('during a purchase that is cancelled: closed then', async () => {
    await show()
    let end: () => void = () => {}
    jest.spyOn(fakeShop, 'buy').mockImplementation(() => new Promise((done) => { end = () => done({ outcome: 'cancelled' }) }))
    await fireEvent.press(screen.getByTestId('buy'))
    await close()
    await act(async () => end())
    expect(await screen.findByText(CLOSED)).toBeTruthy()
    nothingToBuy()
  })

  it('bought before: Pro as ever, with Manage and without a second purchase', async () => {
    useClosed.setState({ closed: true })
    await setFake({ holds: { status: 'on', plan: 'yearly', until: '2027-03-04' } })
    await render(<ProScreen />)
    expect(await screen.findByText('Manage subscription')).toBeTruthy()
    expect(screen.queryByText(CLOSED)).toBeNull()
    nothingToBuy()
  })
})

describe('on Android, where Google is paid', () => {
  const os = Platform.OS
  beforeEach(() => { Platform.OS = 'android' })
  afterEach(() => { Platform.OS = os })

  it('says what Google will charge after the free week, and where it is cancelled', async () => {
    await setFake({ trial: true })
    await render(<ProScreen />)
    const day = formatDayInYear(addDays(todayStr(), 7))
    expect(await screen.findByText(`Then $29.99 a year, from ${day}. Cancel in Google Play a day before and you pay nothing.`)).toBeTruthy()
  })

  it('speaks of a Google account where there is nothing to restore', async () => {
    await show()
    await fireEvent.press(screen.getByText('Restore purchase'))
    expect(await screen.findByText('No purchase on this Google account.')).toBeTruthy()
  })

  it('sells nothing to somebody who subscribed on the iPhone, and says where that is changed', async () => {
    await setFake({ holds: { status: 'on', plan: 'yearly', until: '2027-06-15', store: 'apple' } })
    await render(<ProScreen />)
    expect(await screen.findByText(/^You subscribed on an iPhone/)).toBeTruthy()
    for (const gone of ['Manage subscription', 'Buy once instead']) expect(screen.queryByText(gone)).toBeNull()
    expect(screen.queryByTestId('buy')).toBeNull()
  })
})
