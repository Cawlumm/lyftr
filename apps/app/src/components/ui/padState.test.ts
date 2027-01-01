import { createPad } from './padState'

it('takes no number over the limit, says so, and stops saying so with the next key taken', () => {
  let value = ''
  const pad = createPad({ get: () => ({ rule: { mode: 'decimal', max: 907.2 }, value, set: (next) => { value = next }, name: 'weight' }), next: () => null })
  pad.open('weight')
  for (const k of ['5', '0', '7', '0']) pad.key(k)
  expect([value, pad.store.getState().over]).toEqual(['507', true])
  pad.key('del')
  expect([value, pad.store.getState().over]).toEqual(['50', false])
  pad.key('9')
  pad.key('9')
  pad.open('weight')
  expect(pad.store.getState()).toMatchObject({ text: null, over: false })
})

it('starts a number over when it is tapped again', () => {
  let value = '190'
  const pad = createPad({
    get: (id) => (id === 'weight' ? { rule: { mode: 'decimal', max: 2000 }, value, set: (next) => { value = next }, name: 'weight' } : undefined),
    next: () => null,
  })
  pad.open('weight')
  for (const k of ['5', '2', '0']) pad.key(k)
  expect(value).toBe('520')
  pad.open('weight')
  for (const k of ['1', '9', '5']) pad.key(k)
  expect(value).toBe('195')
})
