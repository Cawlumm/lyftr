jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
import type { Program, StarterPlanRequest } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { buildStarterPlan, NoPlanError, starterRequest } from './starterPlan'
import { EMPTY_ANSWERS } from './useOnboardingFlow'

const plan = (id: number) => ({ id, current_day_index: 0, days: [{ order_index: 0, is_rest_day: false, exercises: [{}] }] }) as unknown as Program
const request = (more: Partial<StarterPlanRequest> = {}): StarterPlanRequest => ({ client_id: 'c', goal: 'build_muscle', days_per_week: 3, experience: 'new', equipment: ['barbell', 'cable'], ...more })
const status = (n: number) => Object.assign(new Error('x'), { response: { status: n, data: {} } })

let create: jest.SpyInstance
let remove: jest.SpyInstance
const remember = jest.fn()

beforeEach(() => {
  remember.mockClear()
  create = jest.spyOn(client.programAPI, 'createStarter').mockResolvedValue(plan(1))
  remove = jest.spyOn(client.programAPI, 'delete').mockResolvedValue({} as never)
})
afterEach(() => jest.restoreAllMocks())

describe('starterRequest', () => {
  it('sends a skipped question as the plain choice', () => {
    expect(starterRequest(EMPTY_ANSWERS, 'c')).toEqual({ client_id: 'c', goal: 'stay_consistent', days_per_week: 3, experience: 'new', equipment: [] })
  })
})

describe('buildStarterPlan', () => {
  it('remembers the request before it leaves', async () => {
    create.mockImplementation(async () => {
      expect(remember).toHaveBeenCalledWith(request())
      return plan(1)
    })
    await expect(buildStarterPlan(request(), null, remember)).resolves.toMatchObject({ id: 1 })
    expect(remember).toHaveBeenCalledTimes(1)
  })

  it('silence keeps the request open; the server\'s own no settles it', async () => {
    create.mockRejectedValueOnce(new Error('timeout'))
    await expect(buildStarterPlan(request(), null, remember)).rejects.toThrow('timeout')
    create.mockRejectedValueOnce(status(502))
    await expect(buildStarterPlan(request(), null, remember)).rejects.toBeTruthy()
    expect(remember).not.toHaveBeenCalledWith(null)
    create.mockRejectedValueOnce(status(422))
    await expect(buildStarterPlan(request(), null, remember)).rejects.toBeTruthy()
    expect(remember).toHaveBeenLastCalledWith(null)
  })

  it('a retry with the same answers only repeats the request', async () => {
    await buildStarterPlan(request({ equipment: ['cable', 'barbell'] }), request(), remember)
    expect(create).toHaveBeenCalledTimes(1)
    expect(remove).not.toHaveBeenCalled()
  })

  it('changed answers replace the plan the open request may have made', async () => {
    create.mockResolvedValueOnce(plan(7)).mockResolvedValueOnce(plan(8))
    await expect(buildStarterPlan(request({ days_per_week: 5 }), request(), remember)).resolves.toMatchObject({ id: 8 })
    expect(create.mock.calls.map(([r]) => r.days_per_week)).toEqual([3, 5])
    expect(remove).toHaveBeenCalledWith(7)
  })

  it('stops before the new plan when the old one cannot be cleared, and goes on when it was never made', async () => {
    remove.mockRejectedValueOnce(new Error('timeout'))
    await expect(buildStarterPlan(request({ days_per_week: 5 }), request(), remember)).rejects.toThrow('timeout')
    expect(create).toHaveBeenCalledTimes(1)
    expect(remember).not.toHaveBeenCalled()
    create.mockRejectedValueOnce(status(422)).mockResolvedValueOnce(plan(9))
    await expect(buildStarterPlan(request({ days_per_week: 5 }), request(), remember)).resolves.toMatchObject({ id: 9 })
  })

  it('a plan with nothing to start is no plan', async () => {
    create.mockResolvedValue({ id: 3, current_day_index: 0, days: [] })
    await expect(buildStarterPlan(request(), null, remember)).rejects.toBeInstanceOf(NoPlanError)
  })
})
