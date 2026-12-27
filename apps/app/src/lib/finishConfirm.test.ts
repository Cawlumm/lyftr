import { i18n } from '@lyftr/shared'
import { finishConfirmCopy } from './finishConfirm'

beforeEach(async () => { await i18n.changeLanguage('en') })

describe('finishConfirmCopy', () => {
  it('offers Discard when nothing at all is ticked', () => {
    expect(finishConfirmCopy(i18n.t, 0, 3).nothingToSave).toBe(true)
  })

  it('does not offer Discard when only warm-ups are ticked: they are saved', () => {
    const copy = finishConfirmCopy(i18n.t, 0, 3, 2)
    expect(copy.nothingToSave).toBe(false)
    expect(copy.confirmLabel).toBe('Finish')
    expect(copy.message).toBe("Only warm-up sets are done. They'll be saved with the workout.")
  })

  it('asks about the sets still open, and says what is saved and what is not', () => {
    const copy = finishConfirmCopy(i18n.t, 2, 16)
    expect(copy.title).toBe('Finish with 14 sets open?')
    expect(copy.message).toBe('2 sets are saved. The open ones are not.')
  })

  it('names the workout when every set is done: the sheet is there for the saving', () => {
    expect(finishConfirmCopy(i18n.t, 3, 3, 3, 'Push A').title).toBe('Finish Push A?')
  })
})
