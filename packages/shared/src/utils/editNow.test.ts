import { editNow } from './editNow'
import { EditError } from './edits'

// A change that needs signal: what each way of failing says.

const offline = async (): Promise<never> => { throw new Error('Network Error') }
const answers = (status: number, data?: unknown) => async (): Promise<never> => { throw { response: { status, data } } }
const read = async () => 'now'

it('reads, shows the change arriving, then makes it on what was read', async () => {
  const seen: string[] = []
  const made = await editNow(read, async (now) => `${now}+1`, (now) => seen.push(now))
  expect(seen).toEqual(['now'])
  expect(made).toEqual({ doc: 'now+1', failure: null })
})

it('needs signal, and tries nothing, when the read gets no answer', async () => {
  const send = jest.fn()
  const arriving = jest.fn()
  expect(await editNow(offline, send, arriving)).toEqual({ failure: { edit: 'signal' } })
  expect(send).not.toHaveBeenCalled()
  expect(arriving).not.toHaveBeenCalled()
})

it.each([['no answer', offline], ['a 502', answers(502)]])('cannot tell after %s to the write', async (_name, send) => {
  expect(await editNow(read, send, () => {})).toEqual({ doc: 'now', failure: { edit: 'unsure' } })
})

it.each([
  ['an ended session', answers(401), { edit: 'signal' }],
  ['a refusal of our server', answers(422, { error: 'no', code: 'TOO_MANY' }), { response: { status: 422, data: { error: 'no', code: 'TOO_MANY' } } }],
  ['a row that is gone', async () => { throw new EditError('row') }, { edit: 'row' }],
  ['a program that is gone', answers(404, { error: 'no', code: 'PROGRAM_NOT_FOUND' }), { edit: 'deleted' }],
])('says what %s means', async (_name, send, failure) => {
  expect((await editNow(read, send, () => {})).failure).toEqual(failure)
})
