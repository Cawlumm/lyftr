import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { Exercise } from '@lyftr/shared'

const mockPush = jest.fn()
let mockPathname = '/workouts/new'
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), navigate: jest.fn(), replace: jest.fn() },
  usePathname: () => mockPathname,
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

import { client, useAuthStore } from '../../lib/lyftr'
import { useMyExercises } from '../../hooks/useMyExercises'
import { resolveExerciseCreate } from '../../lib/exerciseCreateRequests'
import { ExercisePicker } from './ExercisePicker'

jest.mock('../../hooks/useMyExercises', () => ({
  useMyExercises: jest.fn(() => ({ supported: false, items: [], failed: false, reload: jest.fn() })),
}))
const mockMine = useMyExercises as jest.Mock
const mineState = (items: Exercise[] = [], supported = true) =>
  mockMine.mockReturnValue({ supported, items, failed: false, reload: jest.fn() })

const bench: Exercise = {
  id: 1, name: 'Bench Press', muscle_group: 'chest', secondary_muscles: [],
  category: 'strength', equipment: 'barbell', description: '',
}

const fullPage = (): Exercise[] =>
  Array.from({ length: 50 }, (_, i) => ({ ...bench, id: i + 1, name: `Exercise ${i + 1}` }))

const renderPicker = async () =>
  await render(<ExercisePicker selectedIds={[]} onSelect={jest.fn()} onClose={jest.fn()} />)

afterEach(() => {
  jest.restoreAllMocks()
  mockPush.mockClear()
  mockPathname = '/workouts/new'
  mockMine.mockReturnValue({ supported: false, items: [], failed: false, reload: jest.fn() })
})

describe('ExercisePicker (mobile)', () => {
  it('shows the empty-library state with Try again when an unfiltered list is empty', async () => {
    jest.spyOn(client.exerciseAPI, 'list')
      .mockResolvedValueOnce([])
      .mockResolvedValue([bench])
    await renderPicker()

    expect(await screen.findByText('The exercise library is still loading')).toBeTruthy()
    expect(screen.queryByText('No exercises found')).toBeNull()

    await fireEvent.press(screen.getByText('Try again'))

    expect(await screen.findByText('Bench Press')).toBeTruthy()
  })

  it('says the load failed instead of an empty catalogue', async () => {
    const err: any = new Error('timeout of 20000ms exceeded')
    err.code = 'ECONNABORTED'
    jest.spyOn(client.exerciseAPI, 'list').mockRejectedValue(err)
    await renderPicker()

    expect(await screen.findByText("Couldn't load exercises")).toBeTruthy()
    expect(screen.getByText(/didn't respond in time/i)).toBeTruthy()
    expect(screen.getByText('Try again')).toBeTruthy()
    expect(screen.queryByText('The exercise library is still loading')).toBeNull()
    expect(screen.queryByText('No exercises found')).toBeNull()
  })

  it('a search with no matches keeps No exercises found', async () => {
    jest.spyOn(client.exerciseAPI, 'list').mockImplementation(((params?: { q?: string }) =>
      Promise.resolve(params?.q ? [] : fullPage())) as never)
    await renderPicker()
    await screen.findByText('Exercise 1')

    await fireEvent.changeText(screen.getByPlaceholderText('Search exercises…'), 'zzz')

    await waitFor(() => expect(screen.getByText('No exercises found')).toBeTruthy(), { timeout: 2000 })
    expect(screen.queryByText('The exercise library is still loading')).toBeNull()
  })

  describe('custom exercises', () => {
    const mine: Exercise = { ...bench, id: 900, name: 'Soleus Slouch', is_custom: true }
    const type = async (text: string) => {
      await fireEvent.changeText(screen.getByPlaceholderText('Search exercises…'), text)
    }
    const catalog = () => jest.spyOn(client.exerciseAPI, 'list').mockImplementation(((p?: { mine?: boolean }) =>
      Promise.resolve(p?.mine ? [] : [bench])) as never)

    it('shows the create row from two characters, not before', async () => {
      mineState()
      catalog()
      await renderPicker()
      await screen.findByText('Bench Press')
      await type('s')
      expect(screen.queryByLabelText(/Create a custom exercise/)).toBeNull()
      await type('so')
      expect(screen.getByLabelText('Create a custom exercise named So')).toBeTruthy()
      await type('  s ')
      expect(screen.queryByLabelText(/Create a custom exercise/)).toBeNull()
    })

    it('offers the search as a title-cased name, keeping words the user capitalised', async () => {
      mineState()
      catalog()
      await renderPicker()
      await screen.findByText('Bench Press')
      await type('single leg RDL')
      expect(screen.getByLabelText('Create a custom exercise named Single Leg RDL')).toBeTruthy()
    })

    it('has no create row when allowCreate is false or the server does not support it', async () => {
      mineState()
      catalog()
      const { unmount } = await render(<ExercisePicker selectedIds={[]} onSelect={jest.fn()} onClose={jest.fn()} allowCreate={false} />)
      await screen.findByText('Bench Press')
      await type('soleus')
      expect(screen.queryByLabelText(/Create a custom exercise/)).toBeNull()
      await unmount()

      mineState([], false)
      await renderPicker()
      await screen.findByText('Bench Press')
      await type('soleus')
      expect(screen.queryByLabelText(/Create a custom exercise/)).toBeNull()
    })

    it('uses a custom title', async () => {
      catalog()
      await render(<ExercisePicker selectedIds={[]} onSelect={jest.fn()} onClose={jest.fn()} title="Merge into" />)
      expect(await screen.findByText('Merge into')).toBeTruthy()
    })

    it('lists the callers own exercises with the badge, headed, above the catalog', async () => {
      mineState([mine])
      catalog()
      await renderPicker()
      expect(await screen.findByText('Your exercises')).toBeTruthy()
      expect(screen.getByText('Soleus Slouch')).toBeTruthy()
      // The row is Train's: one of your own says so in it.
      expect(screen.getByRole('button', { name: /^Soleus Slouch, Custom.*, Chest, barbell$/ })).toBeTruthy()
      expect(screen.getByLabelText('Search exercises…')).toBeTruthy()
      expect(screen.getByText('From the catalog')).toBeTruthy()
    })

    it('still lists the callers own exercises where Create is not offered (merge target)', async () => {
      mineState([mine])
      catalog()
      await render(<ExercisePicker selectedIds={[]} onSelect={jest.fn()} onClose={jest.fn()} allowCreate={false} />)
      expect(await screen.findByText('Soleus Slouch')).toBeTruthy()
      expect(screen.queryByLabelText(/Create a custom exercise named/)).toBeNull()
    })

    it('says so and offers a retry when the callers own exercises failed to load', async () => {
      const reload = jest.fn()
      mockMine.mockReturnValue({ supported: true, items: [], failed: true, reload })
      catalog()
      await renderPicker()
      expect(await screen.findByText("Couldn't load your exercises.")).toBeTruthy()
      await fireEvent.press(screen.getByRole('button', { name: /Try again/ }))
      expect(reload).toHaveBeenCalled()
    })

    const pressCreate = async (onSelect: jest.Mock, onClose: jest.Mock) => {
      mineState()
      catalog()
      await render(<ExercisePicker selectedIds={[]} onSelect={onSelect} onClose={onClose} />)
      await screen.findByText('Bench Press')
      await type('Soleus Slouch')
      await fireEvent.press(screen.getByLabelText('Create a custom exercise named Soleus Slouch'))
    }

    it('shows no "No exercises found" under the Create row when nothing matched', async () => {
      mineState()
      jest.spyOn(client.exerciseAPI, 'list').mockImplementation(((p?: { q?: string }) => Promise.resolve(p?.q ? [] : [bench])) as never)
      await renderPicker()
      await screen.findByText('Bench Press')
      await type('Soleus Slouch')
      expect(await screen.findByLabelText('Create a custom exercise named Soleus Slouch')).toBeTruthy()
      await waitFor(() => expect(screen.queryByText('Bench Press')).toBeNull(), { timeout: 2000 })
      expect(screen.queryByText('No exercises found')).toBeNull()
      expect(screen.getByText('No exercises match “Soleus Slouch”')).toBeTruthy()
    })

    it('does not say nothing matched while results are listed under the Create row', async () => {
      mineState()
      catalog()
      await renderPicker()
      await screen.findByText('Bench Press')
      await type('Bench')
      expect(await screen.findByLabelText('Create a custom exercise named Bench')).toBeTruthy()
      expect(screen.queryByText(/No exercises match/)).toBeNull()
    })

    describe('Create row placement', () => {
      const rowNames = () => screen.getAllByRole('button')
        .map((b) => String(b.props.accessibilityLabel ?? ''))
        .filter((l) => !l.startsWith('How to') && (l.startsWith('Create a custom exercise') || /Bench|Exercise/.test(l)))
        .map((l) => (l.startsWith('Create') ? 'Create' : l.split(',')[0]))
      const list = (rows: Exercise[]) => jest.spyOn(client.exerciseAPI, 'list').mockImplementation(((p?: { mine?: boolean }) =>
        Promise.resolve(p?.mine ? [] : rows)) as never)
      const close: Exercise = { ...bench, id: 2, name: 'Bench Press Close Grip' }
      const incline: Exercise = { ...bench, id: 3, name: 'Incline Bench Press' }

      it('follows the exact match, ahead of the rest', async () => {
        mineState()
        list([bench, close, incline])
        await renderPicker()
        await screen.findByText('Bench Press')
        await type('bench press')
        await waitFor(() => expect(rowNames()).toEqual(['Bench Press', 'Create', 'Bench Press Close Grip', 'Incline Bench Press']), { timeout: 2000 })
      })

      it('matches without regard to case or accents', async () => {
        mineState()
        list([{ ...bench, name: 'Flexión' }])
        await renderPicker()
        await screen.findByText('Flexión')
        await type('FLEXION')
        const labels = () => screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel ?? ''))
        await waitFor(() => {
          const create = labels().findIndex((l) => l.startsWith('Create a custom'))
          expect(create).toBeGreaterThan(labels().findIndex((l) => l.startsWith('Flexión')))
        }, { timeout: 2000 })
      })

      it('stays right after the exact row when more pages exist', async () => {
        mineState()
        list([bench, ...fullPage().slice(1)])
        await renderPicker()
        await screen.findByText('Bench Press')
        await type('bench press')
        await waitFor(() => expect(rowNames().slice(0, 3)).toEqual(['Bench Press', 'Create', 'Exercise 2']), { timeout: 2000 })
      })

      it('follows an exact match among your own exercises', async () => {
        mineState([{ ...bench, id: 900, name: 'Bench Press', is_custom: true }])
        list([close, incline])
        await renderPicker()
        await screen.findByText('Bench Press Close Grip')
        await type('bench press')
        await waitFor(() => expect(rowNames()).toEqual(['Bench Press', 'Create', 'Bench Press Close Grip', 'Incline Bench Press']), { timeout: 2000 })
      })

      it('heads the list when nothing matches exactly', async () => {
        mineState()
        list([close, incline])
        await renderPicker()
        await screen.findByText('Bench Press Close Grip')
        await type('bench')
        await waitFor(() => expect(rowNames()).toEqual(['Create', 'Bench Press Close Grip', 'Incline Bench Press']), { timeout: 2000 })
      })
    })

    it('Create closes the picker, then opens the create page with the name and a request', async () => {
      const onClose = jest.fn()
      await pressCreate(jest.fn(), onClose)

      expect(onClose).toHaveBeenCalledTimes(1)
      expect(mockPush).toHaveBeenCalledTimes(1)
      const { pathname, params } = mockPush.mock.calls[0][0]
      expect(pathname).toBe('/workouts/exercise/new')
      expect(params).toEqual({ name: 'Soleus Slouch', request: expect.any(String) })
      expect(onClose.mock.invocationCallOrder[0]).toBeLessThan(mockPush.mock.invocationCallOrder[0])
    })

    it('resolving the request hands the created exercise to onSelect, once', async () => {
      const onSelect = jest.fn()
      await pressCreate(onSelect, jest.fn())
      const created: Exercise = { ...bench, id: 901, name: 'Soleus Slouch', muscle_group: 'calves', is_custom: true }
      const { request } = mockPush.mock.calls[0][0].params

      expect(resolveExerciseCreate(request, created)).toBe(true)
      expect(onSelect).toHaveBeenCalledWith(created)
      expect(resolveExerciseCreate(request, created)).toBe(false)
      expect(onSelect).toHaveBeenCalledTimes(1)
    })

    it('opens the create page in the Programs tab when the picker was opened there', async () => {
      mockPathname = '/programs/new'
      await pressCreate(jest.fn(), jest.fn())
      expect(mockPush.mock.calls[0][0].pathname).toBe('/programs/exercise/new')
    })
  })

  // FlatList repeats onEndReached on momentum while a page is in flight: still one request a page.
  it('asks for the next page each time the end is reached, past the third', async () => {
    const pageOf = (n: number): Exercise[] =>
      fullPage().map((e, i) => ({ ...e, id: n * 1000 + i, name: `Exercise ${n}-${i}` }))
    const pending: (() => void)[] = []
    const list = jest.spyOn(client.exerciseAPI, 'list').mockImplementation(((params?: { page?: number }) =>
      new Promise((resolve) => pending.push(() => resolve(pageOf(params?.page ?? 1))))) as never)
    await renderPicker()
    await act(async () => { pending.shift()!() })
    await screen.findByText('Exercise 1-0')

    for (let n = 2; n <= 4; n++) {
      await fireEvent(screen.getByText('Exercise 1-0'), 'endReached')
      await fireEvent(screen.getByText('Exercise 1-0'), 'endReached')
      expect(list).toHaveBeenCalledTimes(n)
      expect(list).toHaveBeenLastCalledWith({ page: n })
      await act(async () => { pending.shift()!() })
    }

    expect(list.mock.calls.map(([params]) => params?.page)).toEqual([1, 2, 3, 4])
  })
})

describe('ExercisePicker: How to from the picture', () => {
  it('opens over the list, and takes the exercise from its foot', async () => {
    jest.spyOn(client.exerciseAPI, 'list').mockResolvedValue([{ ...bench, catalog_name: 'Barbell Bench Press - Medium Grip' }] as never)
    const onSelect = jest.fn()
    await render(<ExercisePicker selectedIds={[]} onSelect={onSelect} onClose={jest.fn()} howToAction="Swap to this one" />)
    await fireEvent.press(await screen.findByLabelText('How to, Bench Press'))
    expect(screen.getAllByTestId('how-to-step')).toHaveLength(3)
    expect(onSelect).not.toHaveBeenCalled()
    await fireEvent.press(screen.getByText('Swap to this one'))
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }))
    expect(screen.queryByTestId('how-to-sheet')).toBeNull()
  })
})

describe('ExercisePicker: left for the create page', () => {
  const press = { ...bench, id: 2, name: 'Leg Press' }
  const open = (onSelectMany: jest.Mock, place = 'day 1') => render(<ExercisePicker place={place} selectedIds={[]} onSelect={jest.fn()} onSelectMany={onSelectMany} onClose={jest.fn()} />)
  const leave = async (onSelectMany: jest.Mock) => {
    mineState()
    jest.spyOn(client.exerciseAPI, 'list').mockResolvedValue([bench, press] as never)
    const { unmount } = await open(onSelectMany)
    await fireEvent.press(await screen.findByLabelText('Add Leg Press with others'))
    await fireEvent.changeText(screen.getByLabelText('Search exercises…'), 'Soleus Slouch')
    await fireEvent.press(screen.getByLabelText('Create a custom exercise named Soleus Slouch'))
    await unmount()
  }

  it('opened again from the same place it has its search and its ticks, once', async () => {
    await leave(jest.fn())
    const again = await open(jest.fn())
    expect(screen.getByLabelText('Search exercises…').props.value).toBe('Soleus Slouch')
    expect(await screen.findByText('Add 1 exercise')).toBeTruthy()
    await again.unmount()
    await open(jest.fn())
    expect(screen.getByLabelText('Search exercises…').props.value).toBe('')
  })

  it('opened from another place it starts empty', async () => {
    await leave(jest.fn())
    mockPathname = '/programs/7'
    await open(jest.fn())
    expect(screen.getByLabelText('Search exercises…').props.value).toBe('')
  })

  it('opened for another day of the same page it starts empty', async () => {
    await leave(jest.fn())
    await open(jest.fn(), 'day 2')
    expect(screen.getByLabelText('Search exercises…').props.value).toBe('')
  })

  it('is gone once somebody signed out', async () => {
    useAuthStore.setState({ isAuthenticated: true })
    await leave(jest.fn())
    await act(async () => { useAuthStore.setState({ isAuthenticated: false }) })
    await act(async () => { useAuthStore.setState({ isAuthenticated: true }) })
    await open(jest.fn())
    expect(screen.getByLabelText('Search exercises…').props.value).toBe('')
  })

  it('an exercise made there is added with the ones ticked before', async () => {
    const many = jest.fn()
    await leave(many)
    const made = { ...bench, id: 901, name: 'Soleus Slouch' }
    expect(resolveExerciseCreate(mockPush.mock.calls[0][0].params.request, made)).toBe(true)
    expect(many).toHaveBeenCalledWith([expect.objectContaining({ id: 2 }), made])
  })
})

describe('ExercisePicker: several at once', () => {
  const rows: Exercise[] = [bench, { ...bench, id: 2, name: 'Squat' }, { ...bench, id: 3, name: 'Row' }]
  const open = async (many = jest.fn(), one = jest.fn()) => {
    jest.spyOn(client.exerciseAPI, 'list').mockResolvedValue(rows)
    await render(<ExercisePicker selectedIds={[]} onSelect={one} onSelectMany={many} onClose={jest.fn()} />)
    await screen.findByText('Squat')
    return { many, one }
  }

  it('takes one at a tap on its row, as before', async () => {
    const { one, many } = await open()
    await fireEvent.press(screen.getByRole('button', { name: /^Squat/ }))
    expect(one).toHaveBeenCalledWith(rows[1])
    expect(many).not.toHaveBeenCalled()
  })

  it('gathers with the round buttons, then rows too, and adds them in the order ticked', async () => {
    const { one, many } = await open()
    await fireEvent.press(screen.getByLabelText('Add Row with others'))
    await fireEvent.press(screen.getByRole('button', { name: /^Bench Press/ }))
    expect(one).not.toHaveBeenCalled()
    await fireEvent.press(screen.getByText('Add 2 exercises'))
    expect(many).toHaveBeenCalledWith([rows[2], rows[0]])
  })

  it('has no round buttons where one is picked', async () => {
    jest.spyOn(client.exerciseAPI, 'list').mockResolvedValue(rows)
    await renderPicker()
    await screen.findByText('Squat')
    expect(screen.queryByLabelText('Add Squat with others')).toBeNull()
  })
})
