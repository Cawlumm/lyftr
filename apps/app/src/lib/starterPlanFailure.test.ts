import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { starterPlanFailure } from './starterPlanFailure'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const answer = (status: number, data: object) => ({ response: { status, data } })

describe('starterPlanFailure', () => {
  beforeEach(() => i18n.changeLanguage('en'))
  afterAll(() => i18n.changeLanguage('en'))

  it('tells "these exercises make no plan" from every other failure', () => {
    const none = starterPlanFailure(answer(422, { code: 'STARTER_UNAVAILABLE', error: 'x' }), 'fallback')
    expect(none.noneFits).toBe(true)
    expect(none.message).toMatch(/may still be loading/)
    for (const err of [answer(422, { code: 'VALIDATION_FAILED', error: 'x' }), answer(503, {}), new Error('timeout')]) {
      expect(starterPlanFailure(err, 'fallback').noneFits).toBe(false)
      expect(starterPlanFailure(err, 'fallback').message).not.toMatch(/may still be loading/)
    }
  })

  it('speaks the reader\'s language', async () => {
    await i18n.changeLanguage('es')
    expect(starterPlanFailure(answer(422, { code: 'STARTER_UNAVAILABLE' }), 'x').message).toMatch(/puede que se estén cargando/)
  })
})
