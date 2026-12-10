import {
  sanitizeDurationInput, durationDigitsToSeconds, secondsToDurationDigits, formatDuration, applyDurationInput, durationEditOf,
  type DurationEdit,
} from './duration'

describe('duration digit mask', () => {
  it('durationDigitsToSeconds: 90, 130, 10000, carries over 59', () => {
    expect(durationDigitsToSeconds('90')).toBe(90)
    expect(durationDigitsToSeconds('130')).toBe(90)
    expect(durationDigitsToSeconds('10000')).toBe(3600)
    expect(durationDigitsToSeconds('9999')).toBe(99 * 60 + 99)
    expect(durationDigitsToSeconds('')).toBe(0)
  })

  it('sanitizeDurationInput folds Arabic-Indic digits', () => {
    expect(sanitizeDurationInput('١٣٠')).toBe('130')
    expect(sanitizeDurationInput('۱۳۰')).toBe('130')
    expect(sanitizeDurationInput('1:30')).toBe('130')
    expect(sanitizeDurationInput('1234567')).toBe('123456')
  })

  it('secondsToDurationDigits reads back through durationDigitsToSeconds', () => {
    expect(secondsToDurationDigits(0)).toBe('')
    expect(secondsToDurationDigits(90)).toBe('130')
    expect(secondsToDurationDigits(3600)).toBe('10000')
    for (const s of [5, 59, 60, 61, 599, 3599, 3661, 86399]) {
      expect(durationDigitsToSeconds(secondsToDurationDigits(s))).toBe(s)
    }
  })
})

describe('duration bounds and display', () => {
  it('durationDigitsToSeconds stops at the server bound of a day', () => {
    expect(durationDigitsToSeconds('240000')).toBe(86400)
    expect(durationDigitsToSeconds('999999')).toBe(86400)
    expect(durationDigitsToSeconds('235959')).toBe(86399)
  })

  it('formatDuration: m:ss under an hour, h:mm:ss from an hour', () => {
    expect(formatDuration(59)).toBe('0:59')
    expect(formatDuration(3599)).toBe('59:59')
    expect(formatDuration(3600)).toBe('1:00:00')
    expect(formatDuration(14700)).toBe('4:05:00')
  })
})

// Locale: en-US (jest here sets none). The parser never reads the locale: a colon and ASCII digits
// are canonical on every keyboard, and non-ASCII digits are folded by number.ts, so the
// Arabic-Indic and Persian cases below stand in for non-en input.
describe('applyDurationInput (en-US; locale-independent, see note above)', () => {
  const empty = durationEditOf(0)
  const type = (keys: string, from: DurationEdit = empty) =>
    [...keys].reduce((prev, k) => applyDurationInput(prev.text + k, prev), from)

  it('bare digits stay the calculator: 25 is 0:25, 130 is 1:30', () => {
    expect(type('25')).toMatchObject({ seconds: 25, text: '0:25', form: 'mask' })
    expect(type('130')).toMatchObject({ seconds: 90, text: '1:30', form: 'mask' })
    expect(type('10000')).toMatchObject({ seconds: 3600, text: '1:00:00' })
  })

  it('editing the clock the calculator shows keeps filling from the right', () => {
    expect(applyDurationInput('1:305', durationEditOf(90))).toMatchObject({ seconds: 13 * 60 + 5, form: 'mask' })
    expect(applyDurationInput('1:3', durationEditOf(90))).toMatchObject({ seconds: 13, form: 'mask' })
    expect(applyDurationInput('', durationEditOf(90))).toMatchObject({ seconds: 0, text: '' })
  })

  it('a colon after the calculator starts m:ss from the digits typed so far', () => {
    expect(type('25:')).toMatchObject({ seconds: 25 * 60, text: '25:', form: 'colon' })
    expect(type('25:00')).toMatchObject({ seconds: 25 * 60, text: '25:00', form: 'colon' })
    expect(type('1:30')).toMatchObject({ seconds: 90, text: '1:30', form: 'colon' })
    expect(type('5:5')).toMatchObject({ seconds: 5 * 60 + 5, text: '5:5' })
  })

  it('a second colon makes h:mm:ss, read left to right', () => {
    expect(type('1:30:')).toMatchObject({ seconds: 3600 + 30 * 60, form: 'colon' })
    expect(type('1:30:15')).toMatchObject({ seconds: 3600 + 30 * 60 + 15, text: '1:30:15' })
    expect(type('0:45:00').seconds).toBe(45 * 60)
  })

  it('100:00 is 100 minutes, not an hour', () => {
    expect(type('100:00')).toMatchObject({ seconds: 6000, text: '100:00' })
  })

  it('refuses seconds or minutes of 60 and over, keeping the last valid value', () => {
    const at = type('99:9')
    expect(at.seconds).toBe(99 * 60 + 9)
    expect(applyDurationInput('99:99', at)).toBe(at)
    const m = type('1:30:')
    expect(applyDurationInput('1:30:60', type('1:30:6'))).toEqual(type('1:30:6'))
    expect(applyDurationInput('1:60:', m)).toBe(m)
    expect(applyDurationInput('1:30:', type('1:30:')).seconds).toBe(5400)
    expect(type('1:60').text).toBe('1:6')
  })

  it('refuses a third digit in a seconds part and a total over a day', () => {
    const at = type('2:30')
    expect(applyDurationInput('2:305', at)).toBe(at)
    expect(type('1500:').text).toBe('15:00')
    const hours = type('24:00:00')
    expect(hours.seconds).toBe(86400)
    expect(applyDurationInput('24:00:01', hours)).toBe(hours)
  })

  it('strips letters and symbols', () => {
    expect(applyDurationInput('2a5', empty)).toMatchObject({ seconds: 25, text: '0:25' })
    expect(applyDurationInput('1m30s', empty).seconds).toBe(90)
    expect(applyDurationInput('abc', durationEditOf(90))).toMatchObject({ seconds: 0, text: '' })
    expect(applyDurationInput('1 : 3x0', durationEditOf(0))).toMatchObject({ seconds: 90, form: 'colon' })
    expect(applyDurationInput('99:59', durationEditOf(0))).toMatchObject({ seconds: 99 * 60 + 59, form: 'colon' })
  })

  it('folds Arabic-Indic and Persian digits on either side of the colon', () => {
    expect(applyDurationInput('٢٥', empty).seconds).toBe(25)
    expect(applyDurationInput('۲:۳۰', empty).seconds).toBe(150)
  })

  it('a leading colon reads as 0 minutes, and colon-only is a value of zero', () => {
    expect(type(':30')).toMatchObject({ seconds: 30, text: ':30', form: 'colon' })
    expect(type(':').seconds).toBe(0)
  })

  it('deleting inside a colon form stays a colon form until the colon is gone', () => {
    const typed = type('25:30')
    expect(applyDurationInput('25:3', typed)).toMatchObject({ seconds: 25 * 60 + 3, text: '25:3', form: 'colon' })
    expect(applyDurationInput('253', typed)).toMatchObject({ seconds: 2 * 60 + 53, form: 'mask' })
  })
})
