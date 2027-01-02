import { anyUnderWay, underWay } from './underWay'
import { createClient } from '../client'
import { switchBackend } from '../backend'

it('counts until the last one ended, well or badly, and hands each on as it is', async () => {
  let end = (_: number) => {}
  const good = new Promise<number>((resolve) => { end = resolve })
  expect(underWay(good)).toBe(good)
  const bad = underWay(Promise.reject(new Error('no')))
  await expect(bad).rejects.toThrow('no')
  expect(anyUnderWay()).toBe(true)
  end(3)
  await good
  await Promise.resolve()
  expect(anyUnderWay()).toBe(false)
  expect(underWay('plain')).toBe('plain')
  expect(anyUnderWay()).toBe(false)
})

it('every call of the client counts', async () => {
  const server = createClient({ get: async () => null, set: async () => {}, remove: async () => {} })
  let end = () => {}
  server.workoutAPI.list = () => new Promise((resolve) => { end = () => resolve([]) })
  const asked = switchBackend(server, () => null).workoutAPI.list({})
  expect(anyUnderWay()).toBe(true)
  end()
  await asked
  await Promise.resolve()
  expect(anyUnderWay()).toBe(false)
})
