import { render } from '@testing-library/react-native'
import { ShareCard } from './ShareCard'
import { CARD_KINDS, type CardKind } from './types'
import type { YearReview } from '@lyftr/shared'

// en-US: the catalog language the test runner initialises with.
const review: YearReview = {
  year: 2026,
  min_workouts: 10,
  eligible: true,
  workouts: 142,
  duration_seconds: 424800,
  volume_lbs: 1284500,
  sets: 2210,
  reps: 17400,
  best_week_streak: 11,
  active_weeks: 44,
  weeks: Array.from({ length: 53 }, (_, i) => i % 5),
  months: Array.from({ length: 12 }, (_, i) => ({ workouts: i + 1, volume_lbs: 80000 + i * 5000 })),
  weekdays: [34, 22, 28, 20, 18, 14, 6],
  hours: Array.from({ length: 24 }, (_, h) => (h === 18 ? 40 : 1)),
  top_exercises: [{ exercise_id: 1, name: 'Bench Press', workouts: 96, sets: 1410 }],
  muscles: [{ muscle: 'chest', sets: 690 }, { muscle: 'lats', sets: 400 }],
  records: { count: 23, top: [{ exercise_id: 2, name: 'Squat', before_lbs: 225, best_lbs: 275, gain_lbs: 50 }] },
}
// A field the server never sends and the card must never read.
const withBodyWeight = { ...review, body_weight_lbs: 987.6 } as YearReview

// react-native-svg keeps a Text's words in its TSpan's `content` prop, which getByText cannot see.
type Node = { type: string; props?: { content?: string | null }; children?: Node[] | null }
const collect = (n: Node | Node[] | null, out: string[] = []): string[] => {
  if (!n) return out
  if (Array.isArray(n)) return n.reduce((acc, c) => collect(c, acc), out)
  if (typeof n.props?.content === 'string') out.push(n.props.content)
  return collect(n.children ?? null, out)
}
const draw = async (kind: CardKind, r: YearReview, name: string | null, unit: 'lbs' | 'kg' = 'lbs') => {
  const { toJSON } = await render(<ShareCard kind={kind} review={r} name={name} weightUnit={unit} />)
  return collect(toJSON() as Node)
}

const FOOTER = 'Tracked with Lyftr · github.com/Cawlumm/lyftr'

describe('ShareCard', () => {
  it.each(CARD_KINDS)('draws the %s card with the footer and no body weight', async (kind: CardKind) => {
    const text = await draw(kind, withBodyWeight, 'Alex')
    expect(text).toContain(FOOTER)
    expect(text.join(' ')).not.toMatch(/987/)
  })

  it('puts the stat on the card', async () => {
    const text = await draw('howOften', review, null)
    expect(text).toContain('142 workouts')
    expect(text).toContain('Best streak 11 weeks')
  })

  it('shows weights in the chosen unit', async () => {
    expect(await draw('total', review, null, 'kg')).toContain('582,640 kg')
    expect(await draw('total', review, null, 'lbs')).toContain('1,284,500 lb')
  })

  it('never splits an emoji into a broken glyph', async () => {
    const text = (await draw('summary', review, '💪'.repeat(20))).join(' ')
    expect(text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/)
    expect(text).toContain('…')
  })

  it('cuts a long name in a wide script by its width, not its length', async () => {
    const jp = '山田太郎例えば長い名前です山田太郎例えば長い名前です'
    const r = { ...review, top_exercises: [{ exercise_id: 9, name: jp, workouts: 12, sets: 40 }] }
    const line = (await draw('top', r, null)).find((t) => t.startsWith('山田'))
    expect(line?.endsWith('…')).toBe(true)
    // 24 Latin characters wide is about 13 ems: no more than 13 one-em glyphs fit.
    expect([...(line ?? '')].length).toBeLessThanOrEqual(14)
  })

  it('counts reps for a bodyweight-only year instead of 0 lb', async () => {
    const bw = { ...review, volume_lbs: 0, reps: 342 }
    const total = await draw('total', bw, null)
    expect(total).toContain('342 reps')
    expect(total.join(' ')).not.toMatch(/\b0 lb/)
    expect(await draw('summary', bw, null)).toContain('342 reps')
  })

  it('draws a greeting on the hello image, not an instruction to tap', async () => {
    const text = (await draw('hello', review, null)).join(' ')
    expect(text).toMatch(/in numbers/)
    expect(text).not.toMatch(/Tap next/)
  })

  it('names the user only when given a name', async () => {
    expect((await draw('hello', review, 'Alex')).join(' ')).toContain('Your 2026, Alex')
    const anon = await draw('hello', review, null)
    expect(anon.join(' ')).not.toMatch(/Alex/)
    expect(anon.join(' ')).toContain('Your 2026')
    expect((await draw('summary', review, null)).join(' ')).not.toMatch(/'s 2026/)
    expect((await draw('summary', review, 'Alex')).join(' ')).toContain("Alex's 2026")
  })

  it('says so when there are no records', async () => {
    const none = { ...review, records: { count: 0, top: [] } }
    expect((await draw('records', none, null)).join(' ')).toContain('No new PRs this year')
  })

  it('survives a year with nothing in it', async () => {
    const empty: YearReview = { ...review, workouts: 0, duration_seconds: 0, volume_lbs: 0, weeks: [], months: [], weekdays: [], hours: [], top_exercises: [], muscles: [] }
    for (const kind of CARD_KINDS) expect(await draw(kind, empty, null)).toContain(FOOTER)
  })
})
