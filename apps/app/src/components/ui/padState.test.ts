import { createPad } from './padState'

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
