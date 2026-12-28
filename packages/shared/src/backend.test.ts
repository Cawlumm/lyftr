import { switchBackend, phoneError, type Backend } from './backend'
import { createClient, apiErrorCode, isNotFound, outboxVerdict } from './client'
import { createMemoryStorage } from './testing/memoryStorage'

const make = () => {
  const server = createClient(createMemoryStorage())
  const list = jest.spyOn(server.workoutAPI, 'list').mockResolvedValue([])
  const remove = jest.spyOn(server.programAPI, 'delete').mockResolvedValue({} as never)
  const phone = { workoutAPI: { list: jest.fn(async () => []) }, programAPI: { delete: jest.fn(async () => ({})) } }
  let on = false
  const client = switchBackend(server, () => (on ? (phone as unknown as Backend) : null))
  return { server, client, list, remove, phone, use: (value: boolean) => { on = value } }
}

it('asks who answers when a function is called, not when it was taken', async () => {
  const { client, list, phone, use } = make()
  const taken = client.workoutAPI.list
  await taken({ limit: 2 })
  use(true)
  await taken({ limit: 3 })
  expect(list.mock.calls).toEqual([[{ limit: 2 }]])
  expect(phone.workoutAPI.list.mock.calls).toEqual([[{ limit: 3 }]])
})

it('keeps the client\'s shape, with the server\'s own api and authAPI', () => {
  const { server, client } = make()
  expect(Object.keys(client).sort()).toEqual(Object.keys(server).sort())
  expect(Object.keys(client.programAPI)).toEqual(Object.keys(server.programAPI))
  expect(client.api).toBe(server.api)
  expect(client.authAPI).toBe(server.authAPI)
})

it('a function replaced on top still reaches both', async () => {
  const { client, remove, phone, use } = make()
  const after = jest.fn()
  const under = client.programAPI.delete
  client.programAPI.delete = async (id) => { const answer = await under(id); after(id); return answer }
  await client.programAPI.delete(1)
  use(true)
  await client.programAPI.delete(2)
  expect(remove).toHaveBeenCalledWith(1)
  expect(phone.programAPI.delete).toHaveBeenCalledWith(2)
  expect(after.mock.calls).toEqual([[1], [2]])
})

it('a refusal by the phone reads as one from the server', () => {
  const gone = phoneError(410, 'WORKOUT_DELETED')
  expect(apiErrorCode(gone)).toBe('WORKOUT_DELETED')
  expect(outboxVerdict(gone)).toBe('gone')
  expect(isNotFound(phoneError(404, 'NOT_FOUND'))).toBe(true)
  expect(outboxVerdict(phoneError(400, 'INVALID_REQUEST'))).toBe('rejected')
})

// Held by the type-check: what a server's delete answers with is not something the phone has.
it('a phone may answer a delete with nothing', () => {
  const nothing = async () => {}
  const deletes: [
    Backend['workoutAPI']['delete'], Backend['programAPI']['delete'], Backend['weightAPI']['delete'],
    Backend['foodAPI']['delete'], Backend['foodAPI']['deleteOwn'], Backend['savedFoodsAPI']['delete'],
    Backend['userAPI']['deleteAccount'],
  ] = [nothing, nothing, nothing, nothing, nothing, nothing, async () => ({})]
  expect(deletes).toHaveLength(7)
})
