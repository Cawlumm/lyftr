import { i18n } from '@lyftr/shared'
import { numberRule, showValue, stepValue, typeKey } from './numberRule'

const type = (keys: string[], mode: 'numeric' | 'decimal' | 'clock', from = '185') =>
  keys.reduce((value, key, i) => typeKey(value, key, i === 0, mode), from)

describe('number line rules', () => {
  afterEach(() => i18n.changeLanguage('en'))

  it('steps as number.ts says, in the unit read', () => {
    expect(numberRule('weight', { unit: 'lbs', equipment: 'barbell' }).step).toBe(5)
    expect(numberRule('weight', { unit: 'kg', equipment: 'barbell' }).step).toBe(2.5)
    expect(numberRule('bodyweight', { unit: 'lbs' }).step).toBe(0.2)
    expect(numberRule('bodyweight', { unit: 'lbs', recent: [182.5] }).step).toBe(0.1)
    expect(numberRule('bodyweight', { unit: 'kg' }).step).toBe(0.1)
  })

  it('stops at its ends', () => {
    expect(stepValue('1', -1, numberRule('sets'))).toBe('1')
    expect(stepValue('', 1, numberRule('grams'))).toBe('10')
    expect(stepValue('182.4', 1, numberRule('bodyweight', { unit: 'lbs' }))).toBe('182.6')
  })

  it('starts over at the first key, and keeps one decimal place', () => {
    expect(type(['1', '8', '2', '.', '4', '7'], 'decimal')).toBe('182.4')
    expect(type(['.', '5'], 'decimal')).toBe('0.5')
    expect(type(['1', '.'], 'numeric')).toBe('1')
    expect(type(['del'], 'decimal')).toBe('')
  })

  it('reads typed digits as a clock', () => {
    // The digits are kept as typed; padState.ts turns them into seconds.
    expect(type(['9', '0', '5'], 'clock')).toBe('905')
    expect(type(['1', '3', '0', 'del'], 'clock')).toBe('13')
    expect(showValue('120', 'clock')).toBe('2:00')
  })

  it('keeps two decimals for a distance and for servings, with either sign', () => {
    const distance = numberRule('distance', { unit: 'kg' })
    expect(distance.decimals).toBe(2)
    for (const sign of ['.', ',']) {
      expect(['5', sign, '2', '5', '7'].reduce((v, k, i) => typeKey(v, k, i === 0, 'decimal', distance.decimals), '')).toBe('5.25')
    }
    expect(numberRule('servings').decimals).toBe(2)
    expect(showValue('5.25', 'decimal', false, 2)).toBe('5.25')
    expect(stepValue('5.25', 1, distance)).toBe('5.35')
    expect(stepValue('1.25', 1, numberRule('servings'))).toBe('1.75')
  })

  it('shows the separator the person reads', async () => {
    await i18n.changeLanguage('es')
    expect(showValue('182.4', 'decimal')).toBe('182,4')
    expect(showValue('182.', 'decimal', true)).toBe('182,')
    expect(showValue('182', 'decimal', true)).toBe('182,0')
  })
})

it('groups a long number as the rest of the app does', async () => {
  await i18n.changeLanguage('en')
  expect(showValue('2300', 'numeric')).toBe('2,300')
})

it('drops a zero typed before a digit', () => {
  expect(typeKey(typeKey('190', '0', true, 'decimal'), '5', false, 'decimal')).toBe('5')
  expect(typeKey('0', '.', false, 'decimal')).toBe('0.')
})
