import { i18n } from '../i18n'
import { BODYWEIGHT_STEP, REP_STEP, setStep, clampStep, clampValue, formatNumber, insertedInto, sanitizeNumericInput, setNumberRegion } from './number'

// The stepping math behind every +/- button in the app. It used to be covered only
// through WeightInput's buttons; those moved to StepperTile (#91), so it's tested
// directly here instead of through whichever component happens to render it.
describe('clampStep', () => {
  it('steps by delta', () => {
    expect(clampStep(100, 2.5)).toBe(102.5)
    expect(clampStep(100, -2.5)).toBe(97.5)
  })

  it('keeps repeated tenths exact — no float dust', () => {
    // 183.6 + 0.1 is 183.70000000000002 in raw IEEE754.
    const up = clampStep(183.6, 0.1)
    expect(up).toBe(183.7)
    expect(clampStep(up, -0.1)).toBe(183.6)
  })

  it('never goes below min, which defaults to 0', () => {
    expect(clampStep(0, -0.1)).toBe(0)
    expect(clampStep(0.05, -1)).toBe(0)
    expect(clampStep(10, -1, { min: 5 })).toBe(9)
    expect(clampStep(5, -1, { min: 5 })).toBe(5)
  })

  it('never goes above max', () => {
    expect(clampStep(999, 2.5, { max: 1000 })).toBe(1000)
    expect(clampStep(100, 2.5, { max: 1000 })).toBe(102.5)
  })

  it('treats a non-finite base as 0 — an empty field steps up from nothing', () => {
    expect(clampStep(NaN, 0.1)).toBe(0.1)
    expect(clampStep(Infinity, 0.1)).toBe(0.1)
  })
})

describe('stepper increments', () => {
  // Locks the three apart. They answer different questions (a body's daily drift, a
  // weight grip on unknown equipment, whole reps) and collapsing any two would silently
  // change what a button does on a screen nobody was looking at.
  it('are distinct, and bodyweight is the finest', () => {
    expect(BODYWEIGHT_STEP).toBe(0.1)
    expect(setStep('weight')).toBe(2.5)
    expect(REP_STEP).toBe(1)
    expect(new Set([BODYWEIGHT_STEP, setStep('weight'), REP_STEP]).size).toBe(3)
  })

  it('bodyweight is as fine as clampStep can express', () => {
    expect(clampStep(100, BODYWEIGHT_STEP)).toBe(100.1)
    // Half a step vanishes: clampStep rounds to 1dp, and 100.05 lands just under the
    // midpoint in IEEE754 so toFixed(1) takes it back to 100. A step finer than
    // BODYWEIGHT_STEP would be a button that does nothing — hence the floor.
    expect(clampStep(100, BODYWEIGHT_STEP / 2)).toBe(100)
  })
})

describe('clampValue', () => {
  it('parses strings and numbers, flooring at min', () => {
    expect(clampValue('170.3')).toBe(170.3)
    expect(clampValue(170.3)).toBe(170.3)
    expect(clampValue('-5')).toBe(0)
    expect(clampValue('-5', 1)).toBe(1)
  })

  it('falls back to min on junk', () => {
    expect(clampValue('')).toBe(0)
    expect(clampValue('abc')).toBe(0)
    expect(clampValue('abc', 5)).toBe(5)
  })
})

// #141: a German user could not enter a decimal weight at all. Android's decimal-pad
// draws the locale's separator and the field deleted it as "not a digit", so these are
// the cases that bug is made of - plus the ones another open-source tracker hit when it fixed the same report
// in its Flutter app.
describe('sanitizeNumericInput', () => {
  const dec = (s: string) => sanitizeNumericInput(s, 'decimal')

  it('accepts a comma as the decimal separator - the reported bug', () => {
    expect(dec('12,5')).toBe('12.5')
  })

  it('accepts a dot too, whatever the locale', () => {
    // The keypad may emit either: a numeric keyboard cannot be pinned to a locale.
    expect(dec('12.5')).toBe('12.5')
  })

  it('keeps a half-typed separator, so the fraction digit can still be typed', () => {
    expect(dec('12,')).toBe('12.')
    expect(dec('12.')).toBe('12.')
  })

  it('takes the FIRST separator, whichever kinds appear', () => {
    // A TextInput re-sends the whole field per keystroke and the cursor can sit inside a
    // prefilled value, so preferring the last would turn one keypress in "82,5" into 825
    // - a silent 10x that backspace cannot undo.
    expect(dec('82,5,')).toBe('82.5')
    expect(dec('12.5.')).toBe('12.5')
  })

  it('does not guess which character was grouping - same rule as other trackers', () => {
    // Telling grouping from a decimal needs the locale's own separator, and then the
    // other character is grouping by definition (react-aria and Expensify both do that).
    // No locale is injected here, so a pasted grouped number keeps the first separator
    // rather than being second-guessed. Typing is unaffected, which is the reported path.
    expect(dec('1.234,5')).toBe('1.2345')
    expect(dec('1,234.5')).toBe('1.2345')
  })

  it('never reads whitespace as a separator', () => {
    // fr, ru, sv, pl, cs, fi, nb and uk group with a space.
    expect(dec('12,50 kg')).toBe('12.50')
    expect(dec('12,5 ')).toBe('12.5')
  })

  it('drops everything that is not a digit or a separator', () => {
    expect(dec('abc12,5kg')).toBe('12.5')
    expect(dec('-12,5')).toBe('12.5')
  })

  it('does not detect grouping - it cannot be, mid-type', () => {
    // "1," arrives with nothing after it, so a grouping-aware rule works on paste and
    // lies while typing. 1,200 is 1.2 by both routes, deliberately.
    expect(dec('1,200')).toBe('1.200')
  })

  it('refuses a separator in numeric mode, so reps stay whole', () => {
    expect(sanitizeNumericInput('8,5', 'numeric')).toBe('85')
    expect(sanitizeNumericInput('8.5', 'numeric')).toBe('85')
  })

  // Ported from Dart's intl (number_parser_base.dart), which Dart's
  // NumberFormat.parse runs on. An ASCII-only input filter strips these before the parser
  // ever sees them, so this is a case such a filter still gets wrong.
  it('folds localised digits instead of deleting them', () => {
    expect(dec('١٢٫٥')).toBe('12.5') // ar_EG: Arabic-Indic
    expect(dec('۱۲٫۵')).toBe('12.5') // fa: Extended Arabic-Indic
    expect(sanitizeNumericInput('٨٥', 'numeric')).toBe('85')
  })

  it('reads U+066B, the decimal separator those keypads emit', () => {
    // Folding the digits alone would leave this as 125 - a silent 10x, worse than the
    // zero it fixes. Dart lists U+066B as DECIMAL_SEP for both fa and ar_EG.
    expect(dec('12٫5')).toBe('12.5')
  })

  it('drops U+066C, their group separator, like any other thousands mark', () => {
    expect(dec('1٬234٫5')).toBe('1234.5')
  })

  it('leaves an empty field empty', () => {
    expect(dec('')).toBe('')
    expect(dec(',')).toBe('.')
  })

  it('caps fractional digits when decimals is given, with both dot and comma', () => {
    expect(sanitizeNumericInput('12.34567', 'decimal', 1)).toBe('12.3')
    expect(sanitizeNumericInput('12,34567', 'decimal', 1)).toBe('12.3')
    expect(sanitizeNumericInput('1.234,5', 'decimal', 1)).toBe('1.2')
    expect(sanitizeNumericInput('12.', 'decimal', 1)).toBe('12.')
    expect(sanitizeNumericInput('12,', 'decimal', 1)).toBe('12.')
    expect(sanitizeNumericInput('5.257', 'decimal', 2)).toBe('5.25')
    expect(sanitizeNumericInput('5,257', 'decimal', 2)).toBe('5.25')
    expect(sanitizeNumericInput('١٢٫٣٤٥', 'decimal', 1)).toBe('12.3')
    expect(sanitizeNumericInput('12.5', 'decimal', 0)).toBe('12')
    expect(sanitizeNumericInput('12,5', 'decimal', 0)).toBe('12')
  })
})

// Display is the reverse trip: canonical in, the app language's notation out. Each case names
// its language, since en is the one where a separator bug never shows.
describe('formatNumber', () => {
  afterEach(async () => { await i18n.changeLanguage('en') })

  it('draws en with a point and grouping', async () => {
    await i18n.changeLanguage('en')
    expect(formatNumber(180.5)).toBe('180.5')
    expect(formatNumber(12160, { grouped: true })).toBe('12,160')
  })

  it('draws es with a comma decimal and a point for grouping', async () => {
    await i18n.changeLanguage('es')
    expect(formatNumber(180.5)).toBe('180,5')
    expect(formatNumber(12160, { grouped: true })).toBe('12.160')
  })

  it('rounds to the decimals asked for', async () => {
    await i18n.changeLanguage('en')
    expect(formatNumber(80.26)).toBe('80.3')
    expect(formatNumber(80.26, { decimals: 0 })).toBe('80')
  })
})

describe('setStep with the plates owned', () => {
  const step = (equipment: string, unit: string, sizes: number[]) => setStep('weight', { equipment, unit, plates: { bar: 45, sizes } })

  it('a bar moves by a pair of the smallest plate', () => {
    expect(step('barbell', 'lbs', [45, 25, 10])).toBe(20)
    expect(step('barbell', 'lbs', [45, 2.5, 1.25])).toBe(2.5)
    expect(step('e-z curl bar', 'kg', [20, 5])).toBe(10)
  })

  it('leaves what is not loaded with plates, and a set with none, as they were', () => {
    expect(step('dumbbell', 'lbs', [10])).toBe(5)
    expect(step('cable', 'kg', [10])).toBe(2.5)
    expect(step('barbell', 'lbs', [])).toBe(5)
    expect(step('barbell', 'kg', [])).toBe(2.5)
  })
})

describe('insertedInto', () => {
  it('finds what was typed, wherever the caret stood', () => {
    expect(insertedInto('255', '6255')).toBe('6')
    expect(insertedInto('255', '2655')).toBe('6')
    expect(insertedInto('255', '2556')).toBe('6')
    expect(insertedInto('55', '555')).toBe('5')
  })
  it('is null for a deletion, a selection typed over, a paste and an empty field', () => {
    for (const [before, raw] of [['255', '25'], ['255', '2'], ['255', '1000'], ['255', '260255'], ['', '2']]) {
      expect(insertedInto(before, raw)).toBeNull()
    }
  })
})

describe('an empty bar', () => {
  it('is the first step up from nothing, and the last one down to it', () => {
    expect(clampStep(0, 2.5, { bar: 20 })).toBe(20)
    expect(clampStep(20, 2.5, { bar: 20 })).toBe(22.5)
    expect(clampStep(20, -2.5, { bar: 20 })).toBe(0)
    // A lighter bar that was typed in steps as it always did.
    expect(clampStep(15, 2.5, { bar: 20 })).toBe(17.5)
  })
})

describe('Spanish follows the region of the phone', () => {
  afterEach(async () => { setNumberRegion(null); await i18n.changeLanguage('en') })
  const both = () => [formatNumber(62.5), formatNumber(12910, { decimals: 0, grouped: true })]

  it('62.5 in Mexico, 62,5 in Spain, and what is typed reads the same in both', async () => {
    await i18n.changeLanguage('es')
    expect(both()).toEqual(['62,5', '12.910'])
    setNumberRegion('MX')
    expect(both()).toEqual(['62.5', '12,910'])
    setNumberRegion('ES')
    expect(both()).toEqual(['62,5', '12.910'])
    expect(sanitizeNumericInput('62,5', 'decimal')).toBe(sanitizeNumericInput('62.5', 'decimal'))
  })

  it('changes nothing in English, and a region it cannot read is none', async () => {
    setNumberRegion('DE')
    expect(formatNumber(62.5)).toBe('62.5')
    await i18n.changeLanguage('es')
    setNumberRegion('not a region')
    expect(formatNumber(62.5)).toBe('62,5')
  })
})
