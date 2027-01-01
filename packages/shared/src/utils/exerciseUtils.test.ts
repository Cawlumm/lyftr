import { shortExerciseName } from './exerciseUtils'
import { i18n } from '../i18n'
import { catalogSyncLines, CUSTOM_EXERCISE_CATEGORIES, CUSTOM_EXERCISE_EQUIPMENT, CUSTOM_EXERCISE_MUSCLES, categoryLabel, equipmentLabel, exerciseBrowseFiltered, exerciseBrowseParams, exerciseCatalogEmpty, exerciseNameFromQuery, exerciseNameMatchesQuery, exerciseSteps, previewStep, howToSteps, instructionSteps, linesToText, textLines, EXERCISE_FILTER_EQUIPMENT, EXERCISE_FILTER_MUSCLES, hasEquipmentToShow, muscleLabel, resolveMuscleSlugs } from './exerciseUtils'

// A stand-in for the per-platform tables — the rule under test is the lookup, not any
// particular library's slug vocabulary.
const TABLE: Record<string, string[]> = {
  chest: ['chest'],
  legs: ['quadriceps', 'hamstring', 'calves', 'gluteal'],
  quadriceps: ['quadriceps'],
  'anterior deltoid': ['front-deltoids'],
}

describe('resolveMuscleSlugs', () => {
  it('maps an exact muscle name to its body-diagram slugs', () => {
    expect(resolveMuscleSlugs('legs', TABLE)).toEqual(['quadriceps', 'hamstring', 'calves', 'gluteal'])
  })

  it('normalizes case and surrounding whitespace before matching', () => {
    expect(resolveMuscleSlugs('  Chest ', TABLE)).toEqual(['chest'])
  })

  it('falls back to a partial match in either direction', () => {
    // key shorter than the table entry
    expect(resolveMuscleSlugs('quad', TABLE)).toEqual(['quadriceps'])
    // key longer than the table entry — free-text names from the exercise DB
    expect(resolveMuscleSlugs('left anterior deltoid head', TABLE)).toEqual(['front-deltoids'])
  })

  it('returns [] for empty or unknown input', () => {
    expect(resolveMuscleSlugs('', TABLE)).toEqual([])
    expect(resolveMuscleSlugs('zzz', TABLE)).toEqual([])
  })
})

// The table equipmentLabel replaced, kept here so English is pinned to what it rendered.
const OLD_EQUIPMENT_LABEL: Record<string, string> = {
  'body-only': 'Bodyweight', 'barbell': 'Barbell', 'dumbbell': 'Dumbbell', 'machine': 'Machine',
  'cable': 'Cable', 'kettlebells': 'Kettlebell', 'bands': 'Bands', 'medicine-ball': 'Med Ball',
  'e-z-curl-bar': 'EZ Bar', 'exercise-ball': 'Exercise Ball', 'foam-roll': 'Foam Roll',
  'none': 'None', 'other': 'Other',
  'body only': 'Bodyweight', 'medicine ball': 'Med Ball', 'e-z curl bar': 'EZ Bar',
  'exercise ball': 'Exercise Ball', 'foam roll': 'Foam Roll',
}

afterEach(async () => { await i18n.changeLanguage('en') })

describe('equipmentLabel', () => {
  it('gives every raw key and pre-migration alias the label the old table did (en)', () => {
    for (const [raw, label] of Object.entries(OLD_EQUIPMENT_LABEL)) {
      expect({ raw, label: equipmentLabel(raw) }).toEqual({ raw, label })
    }
  })

  it('passes an unknown or empty value through as it came', () => {
    expect(equipmentLabel('sandbag')).toBe('sandbag')
    expect(equipmentLabel('')).toBe('')
    expect(equipmentLabel(undefined)).toBe('')
  })

  it('reads in the active language (es), spaced and hyphenated spellings alike', async () => {
    await i18n.changeLanguage('es')
    expect(equipmentLabel('body-only')).toBe('Peso corporal')
    expect(equipmentLabel('body only')).toBe('Peso corporal')
    expect(equipmentLabel('sandbag')).toBe('sandbag')
  })
})

describe('muscleLabel', () => {
  it('gives the slug back unchanged in en, as the screens rendered it before the catalog', () => {
    for (const slug of ['chest', 'full-body', 'quadriceps', 'abs']) {
      expect(muscleLabel(slug)).toBe(slug)
    }
  })

  // The two back slugs are hyphenated for the API, which reads as a typo on a chip.
  it('spaces the hyphenated back slugs in en', () => {
    expect(muscleLabel('lower-back')).toBe('lower back')
    expect(muscleLabel('middle-back')).toBe('middle back')
  })

  it('passes an unknown or empty value through as it came', () => {
    expect(muscleLabel('rotator cuff')).toBe('rotator cuff')
    expect(muscleLabel('lower back')).toBe('lower back')
    expect(muscleLabel('Chest')).toBe('Chest')
    expect(muscleLabel('')).toBe('')
    expect(muscleLabel(undefined)).toBe('')
  })

  it('reads in the active language (es)', async () => {
    await i18n.changeLanguage('es')
    expect(muscleLabel('lower-back')).toBe('espalda baja')
    expect(muscleLabel('chest')).toBe('pecho')
  })
})

describe('categoryLabel', () => {
  it('gives the slug back unchanged in en, as the screens rendered it before the catalog', () => {
    for (const slug of ['strength', 'stretching', 'plyometrics', 'strongman', 'powerlifting', 'cardio', 'olympic-weightlifting']) {
      expect(categoryLabel(slug)).toBe(slug)
    }
  })

  it('shows the pre-migration spaced spelling as it came in en', () => {
    expect(categoryLabel('olympic weightlifting')).toBe('olympic weightlifting')
  })

  it('passes an unknown or empty value through as it came', () => {
    expect(categoryLabel('flexibility')).toBe('flexibility')
    expect(categoryLabel('')).toBe('')
    expect(categoryLabel(undefined)).toBe('')
  })

  it('reads in the active language (es), spaced and hyphenated spellings alike', async () => {
    await i18n.changeLanguage('es')
    expect(categoryLabel('strength')).toBe('fuerza')
    expect(categoryLabel('plyometrics')).toBe('pliometría')
    expect(categoryLabel('olympic-weightlifting')).toBe('halterofilia')
    expect(categoryLabel('olympic weightlifting')).toBe('halterofilia')
    expect(categoryLabel('flexibility')).toBe('flexibility')
  })
})

describe('exerciseCatalogEmpty (locale-independent)', () => {
  const settled = { items: [], hasMore: false, error: null }

  it('is true for an unfiltered page that settled empty', () => {
    expect(exerciseCatalogEmpty('', settled)).toBe(true)
  })

  it('is false for a search that matched nothing', () => {
    expect(exerciseCatalogEmpty('squat', settled)).toBe(false)
  })

  it('is false while a page is still expected', () => {
    expect(exerciseCatalogEmpty('', { ...settled, hasMore: true })).toBe(false)
  })

  it('is false after a failure', () => {
    expect(exerciseCatalogEmpty('', { ...settled, error: 'offline' })).toBe(false)
  })

  it('is false when rows arrived', () => {
    expect(exerciseCatalogEmpty('', { ...settled, items: [{ id: 1 }] })).toBe(false)
  })
})

describe('catalogSyncLines', () => {
  // The clock is 2026-10-10 15:00 local, so "today" times draw as a time alone. English
  // unless a case says otherwise.
  beforeEach(() => { jest.useFakeTimers({ now: new Date(2026, 9, 10, 15, 0) }) })
  afterEach(async () => {
    jest.useRealTimers()
    await i18n.changeLanguage('en')
  })

  const at = (h: number, m = 0) => new Date(2026, 9, 10, h, m).toISOString()

  it('says nothing without a status or from a server too old to send sync fields', () => {
    expect(catalogSyncLines(null)).toEqual([])
    expect(catalogSyncLines({ count: 5 })).toEqual([])
  })

  it('reports the last clean pass', () => {
    expect(catalogSyncLines({ count: 5, last_synced_at: at(14) })).toEqual([{ text: 'Last synced at 2:00 PM', warning: false }])
  })

  it('says Syncing while a pass runs and hides the failure', () => {
    const lines = catalogSyncLines({ count: 5, syncing: true, last_failed: true, last_failure: 'other', last_synced_at: at(14) })
    expect(lines).toEqual([
      { text: 'Last synced at 2:00 PM', warning: false },
      { text: 'Syncing…', warning: false },
    ])
  })

  it('names an unreachable catalog and the retry time', () => {
    expect(catalogSyncLines({ count: 5, last_failed: true, last_failure: 'unreachable', next_attempt_at: at(15, 30) })).toEqual([
      { text: "Last sync couldn't reach the exercise catalog. Trying again at 3:30 PM.", warning: true },
    ])
  })

  it('uses the generic sentence for any other reason, known or not', () => {
    const generic = "Last sync didn't finish. Trying again at 3:30 PM."
    expect(catalogSyncLines({ count: 5, last_failed: true, last_failure: 'other', next_attempt_at: at(15, 30) })[0].text).toBe(generic)
    expect(catalogSyncLines({ count: 5, last_failed: true, last_failure: 'newer' as 'other', next_attempt_at: at(15, 30) })[0].text).toBe(generic)
  })

  it('drops the retry clause when the time is past or unknown', () => {
    const base = { count: 5, last_failed: true, last_failure: 'other' as const }
    expect(catalogSyncLines({ ...base, next_attempt_at: at(14, 59) })[0].text).toBe("Last sync didn't finish.")
    expect(catalogSyncLines({ ...base, next_attempt_at: null })[0].text).toBe("Last sync didn't finish.")
  })

  it('draws in Spanish', async () => {
    await i18n.changeLanguage('es')
    const text = catalogSyncLines({ count: 5, last_failed: true, last_failure: 'other', next_attempt_at: at(15, 30) })[0].text
    expect(text).toContain('Nuevo intento: 15:30.')
  })
})

describe('exerciseBrowseParams', () => {
  const none = { query: '', muscle: null, equipment: null }

  it('omits every empty filter rather than sending an empty one', () => {
    expect(exerciseBrowseParams(none)).toEqual({})
  })

  it('trims the query and treats whitespace-only as no query', () => {
    expect(exerciseBrowseParams({ ...none, query: '  press ' })).toEqual({ q: 'press' })
    expect(exerciseBrowseParams({ ...none, query: '   ' })).toEqual({})
  })

  it('maps muscle and equipment to the server param names', () => {
    expect(exerciseBrowseParams({ query: 'curl', muscle: 'biceps', equipment: 'dumbbell' })).toEqual({
      q: 'curl', muscle_group: 'biceps', equipment: 'dumbbell',
    })
  })
})

describe('exerciseBrowseFiltered', () => {
  it('is false with nothing narrowing the list, true for any one filter', () => {
    expect(exerciseBrowseFiltered({ query: '', muscle: null, equipment: null })).toBe(false)
    expect(exerciseBrowseFiltered({ query: ' ', muscle: null, equipment: null })).toBe(false)
    expect(exerciseBrowseFiltered({ query: 'x', muscle: null, equipment: null })).toBe(true)
    expect(exerciseBrowseFiltered({ query: '', muscle: 'chest', equipment: null })).toBe(true)
    expect(exerciseBrowseFiltered({ query: '', muscle: null, equipment: 'cable' })).toBe(true)
  })
})

describe('exercise filter chips', () => {
  it('only offers slugs the label tables know, so no chip falls back to a raw slug', () => {
    for (const m of EXERCISE_FILTER_MUSCLES) expect(muscleLabel(m)).toBe(i18n.t(`exercises.muscle.${m}`))
    for (const e of EXERCISE_FILTER_EQUIPMENT) expect(equipmentLabel(e)).toBe(i18n.t(`exercises.equipment.${e}`))
  })
})

describe('hasEquipmentToShow', () => {
  it('hides the values the catalogue uses to say nothing', () => {
    for (const none of ['other', 'none', 'None', '', '  ', null, undefined]) expect(hasEquipmentToShow(none)).toBe(false)
  })

  it('shows real equipment, including the legacy spaced spelling', () => {
    for (const real of ['barbell', 'body-only', 'body only', 'e-z-curl-bar']) expect(hasEquipmentToShow(real)).toBe(true)
  })
})

describe('muscle filter chips', () => {
  it('offers no alias the catalogue never returns, and no duplicates', () => {
    for (const dead of ['back', 'abs', 'core', 'legs', 'obliques', 'full-body', 'other']) {
      expect(EXERCISE_FILTER_MUSCLES).not.toContain(dead)
    }
    expect(new Set(EXERCISE_FILTER_MUSCLES).size).toBe(EXERCISE_FILTER_MUSCLES.length)
  })
})

describe('custom exercise taxonomy', () => {
  // The server holds itself to the same JSON (backend/stores/taxonomy_test.go).
  it('offers the muscles the catalogue uses, which are the filter chips; no alias, no "none", no repeats', () => {
    expect([...CUSTOM_EXERCISE_MUSCLES].sort()).toEqual([...EXERCISE_FILTER_MUSCLES].sort())
    for (const dead of ['back', 'abs', 'core', 'legs', 'obliques', 'full-body', 'other']) expect(CUSTOM_EXERCISE_MUSCLES).not.toContain(dead)
    expect(CUSTOM_EXERCISE_EQUIPMENT).not.toContain('none')
    expect(CUSTOM_EXERCISE_EQUIPMENT).toHaveLength(12)
    expect(CUSTOM_EXERCISE_CATEGORIES).toHaveLength(7)
    for (const list of [CUSTOM_EXERCISE_MUSCLES, CUSTOM_EXERCISE_EQUIPMENT, CUSTOM_EXERCISE_CATEGORIES]) expect(new Set(list).size).toBe(list.length)
  })

  it('every value has a label in the catalog', () => {
    for (const m of CUSTOM_EXERCISE_MUSCLES) expect(i18n.exists(`exercises.muscle.${m}`)).toBe(true)
    for (const e of CUSTOM_EXERCISE_EQUIPMENT) expect(i18n.exists(`exercises.equipment.${e}`)).toBe(true)
    for (const c of CUSTOM_EXERCISE_CATEGORIES) expect(i18n.exists(`exercises.category.${c}`)).toBe(true)
  })
})

describe('exerciseNameFromQuery', () => {
  it('capitalises each word of a lowercase search', () => {
    expect(exerciseNameFromQuery('soleus slouch')).toBe('Soleus Slouch')
  })
  it('leaves words that already hold a capital as the user spelled them', () => {
    expect(exerciseNameFromQuery('single leg RDL')).toBe('Single Leg RDL')
    expect(exerciseNameFromQuery('mcGill curl-up')).toBe('mcGill Curl-up')
  })
  it('capitalises only the first word in Spanish', async () => {
    await i18n.changeLanguage('es')
    expect(exerciseNameFromQuery('press de banca')).toBe('Press de banca')
    await i18n.changeLanguage('en')
  })
  it('trims, keeps inner spacing, and handles accents, digits and emoji', () => {
    expect(exerciseNameFromQuery('  élan  3/4 sit-up ')).toBe('Élan  3/4 Sit-up')
    expect(exerciseNameFromQuery('🔥 burner')).toBe('🔥 Burner')
    expect(exerciseNameFromQuery('   ')).toBe('')
  })
})

describe('instructionSteps', () => {
  it('one step per non-empty line, trimmed, blank lines dropped', () => {
    expect(instructionSteps('  Stand tall \n\n   \nPress up\n')).toEqual(['Stand tall', 'Press up'])
  })

  it('drops a leading "N." or "N)" so numbering is uniform, and only there', () => {
    expect(instructionSteps('1. Stand tall\n2) Press up\n10.   Lower\nDo 3. reps')).toEqual(['Stand tall', 'Press up', 'Lower', 'Do 3. reps'])
    // A step that starts with a number keeps it: only "1. " / "2) " is a step number.
    expect(instructionSteps('1.5 reps hold\n2.B')).toEqual(['1.5 reps hold', '2.B'])
  })

  it('nothing for empty or missing text', () => {
    expect(instructionSteps('')).toEqual([])
    expect(instructionSteps(undefined)).toEqual([])
    expect(instructionSteps(' \n ')).toEqual([])
  })
})

describe('exerciseSteps', () => {
  it('uses the list when the server sent one', () => {
    expect(exerciseSteps({ instructions: ['a', 'b'], description: '1. x' })).toEqual(['a', 'b'])
  })

  it('an empty list is an answer, not a missing field', () => {
    expect(exerciseSteps({ instructions: [], description: '1. x' })).toEqual([])
  })

  it('falls back to parsing the description from a server that sends no list', () => {
    expect(exerciseSteps({ description: '1. Stand\n2. Press' })).toEqual(['Stand', 'Press'])
    expect(exerciseSteps({})).toEqual([])
  })
})

describe('textLines / linesToText', () => {
  it('keeps a custom exercise\'s lines as typed: trimmed, blank ones dropped, numbering left alone', () => {
    expect(textLines('1. Stand tall\r\n\n  Press up \nSeat at 4')).toEqual(['1. Stand tall', 'Press up', 'Seat at 4'])
    expect(textLines('')).toEqual([])
    expect(linesToText(['1. Stand tall', 'Press up'])).toBe('1. Stand tall\nPress up')
  })

  it('falls back to the typed lines of a custom exercise when the server sends no list', () => {
    expect(exerciseSteps({ is_custom: true, description: '1. Stand tall\nPress up' })).toEqual(['1. Stand tall', 'Press up'])
    expect(exerciseSteps({ is_custom: false, description: '1. Stand tall\n2. Press up' })).toEqual(['Stand tall', 'Press up'])
  })
})

describe('exerciseNameMatchesQuery', () => {
  it('ignores case, accents and surrounding space', () => {
    expect(exerciseNameMatchesQuery('Plank', ' plank ')).toBe(true)
    expect(exerciseNameMatchesQuery('Flexión de brazos', 'flexion  de brazos')).toBe(true)
  })
  it('is false for a partial or empty query', () => {
    expect(exerciseNameMatchesQuery('Plank Jack', 'plank')).toBe(false)
    expect(exerciseNameMatchesQuery('Plank', '')).toBe(false)
  })
  it('still matches unaccented names when normalize() throws, as on some Hermes builds', () => {
    const spy = jest.spyOn(String.prototype, 'normalize').mockImplementation(() => {
      throw new RangeError('normalize unavailable')
    })
    try {
      expect(exerciseNameMatchesQuery('Plank', ' PLANK ')).toBe(true)
      expect(exerciseNameMatchesQuery('Plank Jack', 'plank')).toBe(false)
    } finally {
      spy.mockRestore()
    }
  })
})

describe('previewStep', () => {
  it('stays quick on a very long run of spaces', () => {
    const started = Date.now()
    expect(previewStep(`Push.${' '.repeat(200_000)}Then rest.`)).toBe('Push. Then rest.')
    expect(Date.now() - started).toBeLessThan(1000)
  })

  // The catalog's own text: the longest first steps a starter plan can hand out, in both languages.
  const LEG_PRESS = "Using a leg press machine, sit down on the machine and place your legs on the platform directly in front of you at a medium (shoulder width) foot stance. (Note: For the purposes of this discussion we will use the medium stance described above which targets overall development; however you can choose any of the three stances described in the foot positioning section)."
  const LEG_PRESS_ES = "En una máquina de prensa de piernas, siéntate y coloca los pies sobre la plataforma justo frente a ti con una postura media (al ancho de los hombros). (Nota: Para esta explicación usaremos la postura media descrita arriba, que trabaja el desarrollo general; sin embargo, puedes elegir cualquiera de las tres posturas descritas en la sección de posición de los pies)."
  const LEG_EXTENSIONS = "For this exercise you will need to use a leg extension machine. First choose your weight and sit on the machine with your legs under the pad (feet pointed forward) and the hands holding the side bars. This will be your starting position. Tip: You will need to adjust the pad so that it falls on top of your lower leg (just above your feet). Also, make sure that your legs form a 90-degree angle between the lower and upper leg. If the angle is less than 90-degrees then that means the knee is over the toes which in turn creates undue stress at the knee joint. If the machine is designed that way, either look for another machine or just make sure that when you start executing the exercise you stop going down once you hit the 90-degree angle."
  const LEG_EXTENSIONS_ES = "Para este ejercicio necesitarás una máquina de extensión de piernas. Primero elige el peso y siéntate en la máquina con las piernas bajo la almohadilla (con los pies apuntando al frente) y las manos sujetando las barras laterales. Esta será tu posición inicial. Consejo: Deberás ajustar la almohadilla para que quede sobre la parte inferior de la pierna (justo por encima de los pies). Además, asegúrate de que las piernas formen un ángulo de 90 grados entre la parte inferior y la superior de la pierna. Si el ángulo es menor de 90 grados, significa que la rodilla queda por delante de los dedos de los pies, lo que genera un estrés excesivo en la articulación de la rodilla. Si la máquina está diseñada así, busca otra máquina o asegúrate de dejar de bajar cuando llegues al ángulo de 90 grados al comenzar el ejercicio."

  it('leaves out the aside and keeps the instruction whole', () => {
    expect(previewStep(LEG_PRESS)).toBe(LEG_PRESS.slice(0, LEG_PRESS.indexOf(' (Note')))
    expect(previewStep(LEG_PRESS_ES)).toBe(LEG_PRESS_ES.slice(0, LEG_PRESS_ES.indexOf(' (Nota')))
  })

  it('stops after the last whole sentence that fits', () => {
    expect(previewStep(LEG_EXTENSIONS)).toBe('For this exercise you will need to use a leg extension machine. First choose your weight and sit on the machine with your legs under the pad (feet pointed forward) and the hands holding the side bars.')
    for (const step of [LEG_EXTENSIONS, LEG_EXTENSIONS_ES]) {
      const shown = previewStep(step)
      expect(shown.length).toBeLessThanOrEqual(200)
      expect(step.startsWith(shown)).toBe(true)
      expect(shown).toMatch(/\.$/)
    }
  })

  it('shows one long sentence whole, and a short or unpunctuated step as it is', () => {
    const long = `Lie down ${'and breathe '.repeat(40)}slowly.`
    expect(previewStep(`${long} Then stop.`)).toBe(long)
    for (const s of ['Push.', 'elbows in, chest up', 'Hold 2.5 cm. wide. Then rest (palms up). Repeat.', '']) expect(previewStep(s)).toBe(s)
  })

  it('keeps every other bracket: they are part of the instruction', () => {
    expect(previewStep('Grab the bar (palms facing down). Lift.')).toBe('Grab the bar (palms facing down). Lift.')
  })
})

describe('howToSteps', () => {
  it('folds a step to its first sentence and drops the sentence about repeating', () => {
    const [a, b, ...rest] = howToSteps([
      'Lie back on a flat bench. Hold the bar with a wide grip.',
      'Push the bar up.',
      'Repeat for the recommended amount of repetitions.',
    ])
    expect(a).toEqual({ first: 'Lie back on a flat bench.', more: ['Hold the bar with a wide grip.'] })
    expect(b).toEqual({ first: 'Push the bar up.', more: [] })
    expect(rest).toEqual([])
  })

  it('gives the first short tip its own line, and no second one', () => {
    const steps = howToSteps([
      'Push up. Then pause. (Tip: make sure that you do not lock your knees.)',
      'Lower slowly. Tip: Breathe in.',
    ])
    expect(steps[0]).toEqual({ first: 'Push up.', more: ['Then pause.', 'Tip: make sure that you do not lock your knees.'], tip: 'Make sure that you do not lock your knees.' })
    expect(steps[1].tip).toBeUndefined()
  })

  it('shows a custom exercise’s lines as typed', () => {
    expect(howToSteps(['Slow down. Stop at the chest.'], true)).toEqual([{ first: 'Slow down. Stop at the chest.', more: [] }])
  })
})

it('leaves the usual grip unsaid, and only that one', () => {
  expect(shortExerciseName('Barbell Bench Press - Medium Grip')).toBe('Barbell Bench Press')
  expect(shortExerciseName('Barbell Bench Press - Wide Grip')).toBe('Barbell Bench Press - Wide Grip')
})

test('the Spanish name of the plain grip is as short as the English one', () => {
  expect(shortExerciseName('Press de banca con barra - agarre medio')).toBe('Press de banca con barra')
})
