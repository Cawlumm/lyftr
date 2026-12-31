import file from './cases/exerciseSearch.json'
import { difference } from './cases/runner'
import { createPhone } from './client'
import type { CatalogExercise } from './context'
import { i18n } from '../i18n'
import { nodeSource } from './testing/nodeDriver'
import { tempDir } from './testing/temp'

interface Input {
  query: string
  locale?: string
  exercises: { name: string; name_es?: string }[]
}

const temp = tempDir()

const catalogueOf = (exercises: Input['exercises']): CatalogExercise[] => exercises.map((e, i) => ({
  n: i + 1,
  id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  slug: `exercise-${i + 1}`,
  name: e.name,
  name_es: e.name_es ?? e.name,
  muscle_group: 'chest',
  secondary_muscles: [],
  equipment: 'barbell',
  category: 'strength',
  tracking_type: 'weight_reps',
}))

it.each(file.cases.map((c) => [c.name, c] as const))('shared search case: %s', async (_name, c) => {
  const input = c.input as Input
  const phone = createPhone({
    source: nodeSource(temp('search.db')),
    catalogue: () => catalogueOf(input.exercises),
    version: '9.9.9',
    now: () => new Date('2026-03-04T05:06:07.000Z'),
    fetch: async () => { throw new Error('offline') },
  })
  await phone.start()
  await i18n.changeLanguage(input.locale ?? 'en')
  try {
    const api = phone.backend({ onHistoryChanged: () => {} })
    const got = await api.exerciseAPI.list({ q: input.query })
    expect(difference(got.map((e) => e.name), c.answer)).toBeNull()
  } finally {
    await i18n.changeLanguage('en')
  }
})
