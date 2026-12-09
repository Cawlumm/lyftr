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

  it('says what is dropped when working sets are unfinished', () => {
    expect(finishConfirmCopy(i18n.t, 2, 3).message).toContain('1 unfinished set')
  })
})
