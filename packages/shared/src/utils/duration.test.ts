import { sanitizeDurationInput, durationDigitsToSeconds, secondsToDurationDigits } from './duration'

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
