import { act, renderHook } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { useEditedFields } from './useEditedFields'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

// Settings saves only the targets changed on this visit, so one shown from the stored copy can never
// overwrite a change made on another device.

const from = { calorie_target: 2000, protein_target: 150 }

it('nothing touched, nothing to save', async () => {
  const { result } = await renderHook(() => useEditedFields(from))
  expect(result.current.changes()).toEqual({})
})

it('only what was changed is saved, and a value typed back is not a change', async () => {
  const { result } = await renderHook(() => useEditedFields(from))
  await act(async () => { result.current.set('protein_target', '180') })
  expect(result.current.changes()).toEqual({ protein_target: 180 })
  await act(async () => { result.current.set('protein_target', '150') })
  expect(result.current.changes()).toEqual({})
})

it('a read arriving while the form is open fills the untouched fields and leaves the touched ones', async () => {
  const { result, rerender } = await renderHook((now: typeof from) => useEditedFields(now), { initialProps: from })
  await act(async () => { result.current.set('protein_target', '180') })
  await rerender({ calorie_target: 2600, protein_target: 140 })
  expect(result.current.text).toEqual({ calorie_target: '2600', protein_target: '180' })
  expect(result.current.changes()).toEqual({ protein_target: 180 })
})

it('keeps what was typed when the save fails, although the store showed it for a moment', async () => {
  const { result, rerender } = await renderHook((now: typeof from) => useEditedFields(now), { initialProps: from })
  await act(async () => { result.current.set('protein_target', '180') })
  const restore = result.current.hold()
  // The optimistic store, then its rollback.
  await rerender({ calorie_target: 2000, protein_target: 180 })
  await rerender(from)
  await act(async () => { restore() })
  expect(result.current.text.protein_target).toBe('180')
  expect(result.current.changes()).toEqual({ protein_target: 180 })
})
