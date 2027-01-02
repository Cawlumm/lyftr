import { Platform } from 'react-native'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { Exercise } from '@lyftr/shared'

const mockReplace = jest.fn()
const mockPush = jest.fn()
const mockSetParams = jest.fn()
let mockParams: { exerciseId: string; merged?: string } = { exerciseId: '5' }
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), replace: (...a: unknown[]) => mockReplace(...a), back: jest.fn(), canGoBack: () => true, setParams: (...a: unknown[]) => mockSetParams(...a) },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: () => {},
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
jest.mock('./MergeExerciseSheet', () => ({ MergeExerciseSheet: () => null }))
jest.mock('./MuscleDiagram', () => ({ MuscleDiagram: () => null }))
let mockSupported = true
let mockPhotos = true
jest.mock('@lyftr/shared', () => {
  const actual = jest.requireActual('@lyftr/shared')
  return { ...actual, customExercises: () => mockSupported, customExercisePhotos: () => mockPhotos }
})
// The history block reads the server's capability flag; the unit tests assume a current server.
let mockInfo: Record<string, boolean> = { exercise_history: true }
jest.mock('../../lib/lyftr', () => {
  const actual = jest.requireActual('../../lib/lyftr')
  return { ...actual, useServerInfo: () => mockInfo }
})
const mockPick = jest.fn()
jest.mock('../../lib/exercisePhoto', () => ({
  cameraSupported: true,
  uploadPart: (p: { uri: string }) => ({ uri: p.uri }),
  pickExercisePhoto: (...a: unknown[]) => mockPick(...a),
}))

import { client, useWorkoutSession } from '../../lib/lyftr'
import { ExerciseDetailScreen } from './ExerciseDetailScreen'

const base: Exercise = {
  id: 5, name: 'Soleus Slouch', muscle_group: 'calves', secondary_muscles: [],
  category: 'strength', equipment: 'body-only', description: '1. not a step\nsecond line',
}
const customRow: Exercise = { ...base, is_custom: true, archived: false, description: '1. keep it slow' }

const neverDone = {
  workouts: 0, bodyweight: false, last: null, best_set: null, est_1rm: null, records: [], bodyweight_records: null,
  recent: [], record_workout_ids: [], range_counts: { '30': 0, '90': 0, '365': 0, all: 0 },
}
const mockHistory = () => {
  jest.spyOn(client.exerciseAPI, 'getSummary').mockResolvedValue(neverDone)
  jest.spyOn(client.exerciseAPI, 'getProgress').mockResolvedValue({ bucket: 'workout', points: [], last_started_at: null })
}

const load = async (ex: Exercise) => {
  jest.spyOn(client.exerciseAPI, 'get').mockResolvedValue(ex)
  mockHistory()
  await render(<ExerciseDetailScreen backFallback="/workouts" />)
  await screen.findByText(ex.name)
}

beforeEach(() => { mockInfo = { exercise_history: true }; mockSupported = true; mockPhotos = true; mockPick.mockReset() })
afterEach(() => { jest.restoreAllMocks(); mockReplace.mockReset(); useWorkoutSession.getState().cancelSession() })

describe('ExerciseDetailScreen custom exercises', () => {
  it('shows none of a catalog exercise\'s written steps on a phone, and no empty part for them', async () => {
    await load({ ...base, instructions: ['First step', 'Second step'] })
    expect(screen.queryByText(/First step|No instructions/)).toBeNull()
    expect(screen.queryByRole('heading', { name: 'How to' })).toBeNull()
  })

  it('gives a catalog row with nothing to change no menu', async () => {
    await load({ ...base, name: 'Face Pull' })
    expect(screen.getByText('Calves, bodyweight')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Exercise actions' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'How to' })).toBeTruthy()
  })

  it('says a custom row is yours and gives it the menu', async () => {
    await load(customRow)
    expect(screen.getByText('Calves, bodyweight, Yours')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Exercise actions' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'How to' })).toBeTruthy()
    expect(screen.queryByText('Notes')).toBeNull()
  })

  it('shows a custom exercise\'s lines as typed: no numbers added, its own kept', async () => {
    await load({ ...customRow, instructions: ['Seat at 4', '1. Brace'] })
    expect(screen.getByText('Seat at 4')).toBeTruthy()
    expect(screen.getByText('1. Brace')).toBeTruthy()
    expect(screen.queryByText('2.')).toBeNull()
  })

  it('numbers the server\'s list, not the description, on the web', async () => {
    jest.replaceProperty(Platform, 'OS', 'web')
    await load({ ...base, description: '1. Old text', instructions: ['First step', 'Second step'] })
    expect(screen.getByText(/First step/)).toBeTruthy()
    expect(screen.getByText('2')).toBeTruthy()
    expect(screen.queryByText(/Old text/)).toBeNull()
  })

  it('a catalog exercise without instructions says so on the web; no link to add them', async () => {
    jest.replaceProperty(Platform, 'OS', 'web')
    await load({ ...base, description: '' })
    expect(screen.getByText('No instructions for this exercise yet.')).toBeTruthy()
    expect(screen.queryByText('Add instructions')).toBeNull()
  })

  it('shows the lines the workout shows where the catalogue has no steps', async () => {
    await load({ ...base, name: 'Face Pull', description: '' })
    expect(screen.queryByText('No instructions for this exercise yet.')).toBeNull()
    expect(screen.getAllByTestId('how-to-step').length).toBeGreaterThan(0)
  })

  it('your own exercise without instructions links to its edit page', async () => {
    await load({ ...customRow, description: '' })
    expect(screen.queryByText('No instructions for this exercise yet.')).toBeNull()
    await fireEvent.press(screen.getByText('Add instructions'))
    expect(mockPush).toHaveBeenCalledWith('/workouts/exercise/5/edit')
  })

  it('hides the actions on a server without custom exercises', async () => {
    mockSupported = false
    await load(customRow)
    expect(screen.queryByRole('button', { name: 'Exercise actions' })).toBeNull()
  })

  it('archives from the menu and then shows the archived note', async () => {
    const archive = jest.spyOn(client.exerciseAPI, 'archive').mockResolvedValue({ ...customRow, archived: true })
    await load(customRow)
    await fireEvent.press(screen.getByRole('button', { name: 'Exercise actions' }))
    await fireEvent.press(await screen.findByText('Put away'))

    await waitFor(() => expect(archive).toHaveBeenCalledWith(5), { timeout: 2000 })
    expect(await screen.findByText(/It is not in the list any more/)).toBeTruthy()
    expect((await screen.findAllByText('Put away')).length).toBeGreaterThan(0)
  })

  it('Restore on the archived note unarchives and says so', async () => {
    const unarchive = jest.spyOn(client.exerciseAPI, 'unarchive').mockResolvedValue({ ...customRow, archived: false })
    await load({ ...customRow, archived: true })
    await fireEvent.press(screen.getByRole('button', { name: 'Bring back' }))
    await waitFor(() => expect(unarchive).toHaveBeenCalledWith(5))
    await waitFor(() => expect(screen.queryByText(/It is not in the list any more/)).toBeNull())
    expect(await screen.findByText('Brought back')).toBeTruthy()
  })

  it('has no Restore on a merged exercise note', async () => {
    await load({ ...customRow, archived: true, merged_into_id: 9 })
    expect(screen.queryByRole('button', { name: 'Bring back' })).toBeNull()
  })

  it('offers no actions at all on a merged exercise: the merge cannot be undone', async () => {
    await load({ ...customRow, archived: true, merged_into_id: 9 })
    expect(screen.queryByRole('button', { name: 'Exercise actions' })).toBeNull()
  })

  it('says the merge worked on arriving at the kept exercise, once', async () => {
    mockParams = { exerciseId: '5', merged: 'Soleus Slouch' }
    try {
      await load(customRow)
      expect(await screen.findByText('Merged “Soleus Slouch” into this exercise')).toBeTruthy()
      expect(mockSetParams).toHaveBeenCalledWith({ merged: undefined })
    } finally {
      mockParams = { exerciseId: '5' }
    }
  })

  it('Undo on the archive toast restores it', async () => {
    jest.spyOn(client.exerciseAPI, 'archive').mockResolvedValue({ ...customRow, archived: true })
    const unarchive = jest.spyOn(client.exerciseAPI, 'unarchive').mockResolvedValue({ ...customRow, archived: false })
    await load(customRow)
    await fireEvent.press(screen.getByRole('button', { name: 'Exercise actions' }))
    await fireEvent.press(await screen.findByText('Put away'))
    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }, { timeout: 2000 }))
    await waitFor(() => expect(unarchive).toHaveBeenCalledWith(5))
    await waitFor(() => expect(screen.queryByText(/It is not in the list any more/)).toBeNull())
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('disables the actions while an archive is in flight, so a second tap cannot send it again', async () => {
    let settle: (e: Exercise) => void = () => {}
    const archive = jest.spyOn(client.exerciseAPI, 'archive').mockImplementation(() => new Promise((r) => { settle = r }))
    await load(customRow)
    await fireEvent.press(screen.getByRole('button', { name: 'Exercise actions' }))
    await fireEvent.press(await screen.findByText('Put away'))
    await waitFor(() => expect(archive).toHaveBeenCalledTimes(1), { timeout: 2000 })

    expect(screen.getByRole('button', { name: 'Exercise actions' })).toBeDisabled()
    await act(async () => { settle({ ...customRow, archived: true }) })
    expect(await screen.findByText(/It is not in the list any more/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Exercise actions' })).toBeEnabled()
  })

  // The session holds a copy of each exercise from when it was added. A custom one can be
  // renamed or archived from this page mid-workout, so reopening it must not show that copy.
  describe('an exercise in the active session', () => {
    const inSession = (ex: Exercise) => useWorkoutSession.setState({
      session: { name: 'W', started_at: new Date().toISOString(), exercises: [{ exercise_id: ex.id, exercise: ex, notes: '', rest_seconds: 90, sets: [] }] },
    } as never)
    afterEach(() => act(() => { useWorkoutSession.setState({ session: null } as never) }))

    it('reads a custom exercise from the server, not the session copy', async () => {
      inSession({ ...customRow, name: 'Old Name' })
      await load({ ...customRow, name: 'New Name', archived: true })
      expect(screen.queryByText('Old Name')).toBeNull()
      expect(screen.getByText(/It is not in the list any more/)).toBeTruthy()
    })

    it('falls back to the session copy of a custom exercise when the server cannot be reached', async () => {
      inSession({ ...customRow, name: 'Offline Copy' })
      jest.spyOn(client.exerciseAPI, 'get').mockRejectedValue(new Error('offline'))
      mockHistory()
      await render(<ExerciseDetailScreen backFallback="/workouts" />)
      expect(await screen.findByText('Offline Copy')).toBeTruthy()
    })

    it('shows the copy of a catalog exercise at once, then the steps the server has, on the web', async () => {
      jest.replaceProperty(Platform, 'OS', 'web')
      inSession({ ...base, name: 'Catalog Copy', instructions: [], description: '' })
      let answer: (ex: Exercise) => void = () => {}
      jest.spyOn(client.exerciseAPI, 'get').mockReturnValue(new Promise((r) => { answer = r }))
      mockHistory()
      await render(<ExerciseDetailScreen backFallback="/workouts" />)
      expect(await screen.findByText('Catalog Copy')).toBeTruthy()
      // Missing steps are not known yet, so the page does not claim there are none.
      expect(screen.queryByText('No instructions for this exercise yet.')).toBeNull()
      await act(async () => answer({ ...base, name: 'Catalog Copy', instructions: ['Stand tall.'] }))
      expect(await screen.findByText(/Stand tall\./)).toBeTruthy()
    })

    it('keeps the copy of a catalog exercise when the server cannot be reached', async () => {
      jest.replaceProperty(Platform, 'OS', 'web')
      inSession({ ...base, name: 'Catalog Copy', instructions: ['Stand tall.'] })
      jest.spyOn(client.exerciseAPI, 'get').mockRejectedValue(new Error('offline'))
      mockHistory()
      await render(<ExerciseDetailScreen backFallback="/workouts" />)
      expect(await screen.findByText('Catalog Copy')).toBeTruthy()
      expect(screen.getByText(/Stand tall\./)).toBeTruthy()
    })
  })

  it('links to the exercise it was merged into', async () => {
    await load({ ...customRow, archived: true, merged_into_id: 9 })
    expect(screen.getByText(/Merged\.|Now part of/)).toBeTruthy()
    await fireEvent.press(screen.getByText('Open'))
    expect(mockReplace).toHaveBeenCalledWith('/workouts/exercise/9')
  })
})

describe('ExerciseDetailScreen large picture', () => {
  const pictured: Exercise = { ...base, image_url: 'https://c.test/a.jpg', image_url_end: 'https://c.test/b.jpg' }

  it('shows the body, with its muscles named once below, in place of a catalog exercise\'s photo', async () => {
    await load({ ...pictured, muscle_group: 'chest' })
    await fireEvent(screen.getByTestId('exercise-drawn'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 260 } } })
    expect(screen.getAllByTestId('body-figures', { includeHiddenElements: true })).toHaveLength(1)
    expect(screen.queryByTestId('exercise-picture')).toBeNull()
  })

  it('shows one whose muscle is not on the body as its equipment, and asks for no photo', async () => {
    await load({ ...pictured, muscle_group: 'other' })
    expect(screen.getByTestId('exercise-top')).toBeTruthy()
    expect(JSON.stringify(screen.toJSON())).not.toContain('c.test')
  })

  it('hands one whose muscle is not on the body both photos on the web', async () => {
    jest.replaceProperty(Platform, 'OS', 'web')
    await load({ ...pictured, muscle_group: 'other' })
    await fireEvent(screen.getByTestId('exercise-picture'), 'load')
    await fireEvent(screen.getByTestId('exercise-picture-end', { includeHiddenElements: true }), 'load')
    expect(screen.getByRole('button', { name: 'Pause the movement' })).toBeTruthy()
  })

})

describe('ExerciseDetailScreen history', () => {
  it('leads one never done with the steps, then the muscles, and says nothing of history', async () => {
    await load({ ...base, name: 'Face Pull' })
    await waitFor(() => expect(client.exerciseAPI.getSummary).toHaveBeenCalled())
    const text = JSON.stringify(screen.toJSON())
    expect(text.indexOf('How to')).toBeGreaterThan(-1)
    expect(text.indexOf('How to')).toBeLessThan(text.indexOf('"Muscles"'))
    expect(screen.queryByText('Every time')).toBeNull()
    expect(screen.queryByText('How it moved')).toBeNull()
    expect(screen.getByRole('button', { name: 'Start a workout with it' })).toBeTruthy()
  })

  it('no longer asks for the old prs and history endpoints', async () => {
    const prs = jest.spyOn(client.exerciseAPI, 'getPRs')
    const hist = jest.spyOn(client.exerciseAPI, 'getHistory')
    await load(base)
    expect(prs).not.toHaveBeenCalled()
    expect(hist).not.toHaveBeenCalled()
  })

  it('keeps the page when the history fails to load, with a retry inside the block', async () => {
    jest.spyOn(client.exerciseAPI, 'get').mockResolvedValue(base)
    jest.spyOn(client.exerciseAPI, 'getSummary').mockRejectedValue(new Error('boom'))
    await render(<ExerciseDetailScreen backFallback="/workouts" />)
    expect(await screen.findByText("Couldn't load your history")).toBeTruthy()
    expect(screen.getByText('Soleus Slouch')).toBeTruthy()
    expect(screen.queryByText("Couldn't load this exercise")).toBeNull()
  })
})

describe('ExerciseDetailScreen pinned button', () => {
  it('starts a workout with the exercise when none is running', async () => {
    await load(base)
    await fireEvent.press(screen.getByRole('button', { name: 'Start a workout with it' }))
    expect(useWorkoutSession.getState().session?.exercises.map((e) => e.exercise_id)).toEqual([5])
    expect(mockPush).toHaveBeenCalledWith('/workouts/active')
  })

  it('adds it to the running workout and opens it', async () => {
    useWorkoutSession.getState().startSession('W', [])
    await load(base)
    await fireEvent.press(screen.getByRole('button', { name: 'Add it to your workout' }))
    expect(useWorkoutSession.getState().session?.exercises.map((e) => e.exercise_id)).toEqual([5])
  })

  it('only goes to the workout when it already has the exercise', async () => {
    useWorkoutSession.getState().startSession('W', [{ exercise_id: 5, exercise: base, notes: '', sets: [] }])
    await load(base)
    await fireEvent.press(screen.getByRole('button', { name: 'Go to your workout' }))
    expect(useWorkoutSession.getState().session?.exercises).toHaveLength(1)
    expect(mockPush).toHaveBeenCalledWith('/workouts/active')
  })

  it('adds to the day that is up next, and Undo takes it out again', async () => {
    mockInfo = { exercise_history: true, program_edits: true }
    const day = { id: 2, name: 'Push A', is_rest_day: false, order_index: 0, exercises: [{ id: 90, exercise_id: 1, sets: [] }] }
    jest.spyOn(client.programAPI, 'list').mockResolvedValue([{ id: 1, name: 'PPL', current_day_index: 0, days: [day] }] as never)
    const add = jest.spyOn(client.programAPI, 'addExercises').mockImplementation(async (_p, _d, data) => ({
      days: [{ ...day, exercises: [...day.exercises, { id: 91, exercise_id: 5, client_id: data.exercises[0].client_id, sets: [] }] }],
    }) as never)
    const remove = jest.spyOn(client.programAPI, 'removeExercise').mockResolvedValue({ days: [day] } as never)
    await load(base)

    await fireEvent.press(await screen.findByRole('button', { name: 'Add to Push A' }))
    expect(add).toHaveBeenCalledWith(1, 2, { exercises: [expect.objectContaining({ exercise_id: 5, sets: [{ target_reps: 0, target_weight: 0 }] })] })
    // It is in the day now, so the button goes back to starting.
    expect(await screen.findByRole('button', { name: 'Start a workout with it' })).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith(1, 2, 91))
    expect(await screen.findByRole('button', { name: 'Add to Push A' })).toBeTruthy()
  })
})

describe('ExerciseDetailScreen add to the next day', () => {
  it('adds once, however often it is tapped', async () => {
    mockInfo = { exercise_history: true, program_edits: true }
    const day = { id: 2, name: 'Push A', is_rest_day: false, order_index: 0, exercises: [{ id: 90, exercise_id: 1, sets: [] }] }
    jest.spyOn(client.programAPI, 'list').mockResolvedValue([{ id: 1, name: 'PPL', current_day_index: 0, days: [day] }] as never)
    const add = jest.spyOn(client.programAPI, 'addExercises').mockReturnValue(new Promise(() => {}) as never)
    await load(base)
    const button = await screen.findByRole('button', { name: 'Add to Push A' })
    await fireEvent.press(button)
    await fireEvent.press(button)
    expect(add).toHaveBeenCalledTimes(1)
  })
})

describe('ExerciseDetailScreen photo', () => {
  const staged = { uri: 'file:///p.jpg', name: 'photo.jpg', type: 'image/jpeg' as const }
  const openMenu = async () => fireEvent.press(screen.getByRole('button', { name: 'Exercise actions' }))

  it('offers Add photo on a custom exercise without one, and no Remove', async () => {
    await load(customRow)
    await openMenu()
    expect(await screen.findByText('Photo')).toBeTruthy()
    expect(screen.queryByText('Remove the photo')).toBeNull()
  })

  it('opens the edit page from the menu, inside the same tab', async () => {
    await load(customRow)
    await openMenu()
    await fireEvent.press(await screen.findByText('Edit'))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/workouts/exercise/5/edit'), { timeout: 2000 })
  })

  it('offers no photo actions on a server without photos', async () => {
    mockPhotos = false
    await load(customRow)
    await openMenu()
    await screen.findByText('Edit')
    expect(screen.queryByText('Photo')).toBeNull()
  })

  it('uploads the picked photo and shows the updated exercise', async () => {
    mockPick.mockResolvedValue({ status: 'picked', photo: staged })
    const upload = jest.spyOn(client.exerciseAPI, 'uploadPhoto').mockResolvedValue({ ...customRow, photo_id: 'p1' })
    const photo = jest.spyOn(client.exerciseAPI, 'photo').mockResolvedValue(new Blob(['x']))
    await load(customRow)
    await openMenu()
    await fireEvent.press(await screen.findByText('Photo'))
    await fireEvent.press(await screen.findByText('Choose from your photos'))
    await waitFor(() => expect(upload).toHaveBeenCalledWith(5, { uri: 'file:///p.jpg' }), { timeout: 2000 })
    expect(await screen.findByText('Photo updated')).toBeTruthy()
    await waitFor(() => expect(photo).toHaveBeenCalledWith(5, 'full', 'p1'))
  })

  it('says why when the upload fails and keeps the screen', async () => {
    mockPick.mockResolvedValue({ status: 'picked', photo: staged })
    jest.spyOn(client.exerciseAPI, 'uploadPhoto').mockRejectedValue(new Error('boom'))
    await load(customRow)
    await openMenu()
    await fireEvent.press(await screen.findByText('Photo'))
    await fireEvent.press(await screen.findByText('Choose from your photos'))
    expect(await screen.findByText("Can't reach the server right now.", undefined, { timeout: 2000 })).toBeTruthy()
    // The sheet stays up with what went wrong and the way to send the same picture again.
    expect(screen.getByText('The last one did not go up')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Again' }))
    await waitFor(() => expect(client.exerciseAPI.uploadPhoto).toHaveBeenCalledTimes(2))
    expect(mockPick).toHaveBeenCalledTimes(1)
  })

  it('removes the photo from the menu', async () => {
    jest.spyOn(client.exerciseAPI, 'photo').mockResolvedValue(new Blob(['x']))
    const del = jest.spyOn(client.exerciseAPI, 'deletePhoto').mockResolvedValue(customRow)
    await load({ ...customRow, photo_id: 'p1' })
    await openMenu()
    await fireEvent.press(await screen.findByText('Remove the photo'))
    await waitFor(() => expect(del).toHaveBeenCalledWith(5), { timeout: 2000 })
    expect(await screen.findByText('Photo removed')).toBeTruthy()
  })

  it('never requests a photo for an exercise without photo_id', async () => {
    const photo = jest.spyOn(client.exerciseAPI, 'photo')
    await load(customRow)
    expect(photo).not.toHaveBeenCalled()
  })
})

describe('ExerciseDetailScreen tracking type', () => {
  const catalog: Exercise = { ...base, tracking_type: 'weight_reps', tracking_type_overridden: false }
  const openLog = async (now: string) => {
    await fireEvent.press(screen.getByRole('button', { name: 'Exercise actions' }))
    await fireEvent.press(await screen.findByText(`What you log: ${now}`))
    await screen.findByRole('button', { name: 'Save' }, { timeout: 2000 })
  }

  it('ExerciseDetailScreen: catalog exercise can change and reset its tracking type', async () => {
    const set = jest.spyOn(client.exerciseAPI, 'setTrackingType').mockResolvedValue({ ...catalog, tracking_type: 'time', tracking_type_overridden: true })
    const clear = jest.spyOn(client.exerciseAPI, 'clearTrackingType').mockResolvedValue(catalog)
    await load(catalog)
    await openLog('Weight and reps')
    expect(screen.queryByText('Reset to default')).toBeNull()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await fireEvent.press(await screen.findByRole('radio', { name: 'Time' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(set).toHaveBeenCalledWith(5, 'time'))
    expect(await screen.findByText('Tracking updated.')).toBeTruthy()

    await openLog('Time')
    await fireEvent.press(await screen.findByRole('button', { name: 'Reset to default' }))
    await waitFor(() => expect(clear).toHaveBeenCalledWith(5))
    await fireEvent.press(screen.getByRole('button', { name: 'Exercise actions' }))
    expect(await screen.findByText('What you log: Weight and reps')).toBeTruthy()
  })

  it('ExerciseDetailScreen: the sheet says which sets change and that past workouts keep their values', async () => {
    await load(catalog)
    await openLog('Weight and reps')
    expect(await screen.findByText(/including a workout in progress\. Past workouts keep the values they were logged with/)).toBeTruthy()
  })

  it('ExerciseDetailScreen: a new type reaches the running workout and is confirmed', async () => {
    jest.spyOn(client.exerciseAPI, 'setTrackingType').mockResolvedValue({ ...catalog, tracking_type: 'time', tracking_type_overridden: true })
    useWorkoutSession.getState().startSession('Now', [
      { exercise_id: 5, exercise: catalog, notes: '', sets: [{ set_number: 1, target_reps: 0, target_weight: 0, actual_reps: 5, actual_weight: 50, completed: true }] },
    ] as never)
    await load(catalog)
    await openLog('Weight and reps')
    await fireEvent.press(await screen.findByRole('radio', { name: 'Time' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Tracking updated, including your workout in progress.')).toBeTruthy()
    expect(useWorkoutSession.getState().session!.exercises[0].exercise.tracking_type).toBe('time')
    expect(useWorkoutSession.getState().session!.exercises[0].sets[0]).toMatchObject({ actual_reps: 5, actual_weight: 50 })
    useWorkoutSession.getState().cancelSession()
  })

  it('ExerciseDetailScreen: outside a workout the confirmation does not mention one', async () => {
    jest.spyOn(client.exerciseAPI, 'setTrackingType').mockResolvedValue({ ...catalog, tracking_type: 'time', tracking_type_overridden: true })
    await load(catalog)
    await openLog('Weight and reps')
    await fireEvent.press(await screen.findByRole('radio', { name: 'Time' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Tracking updated.')).toBeTruthy()
  })

  it('ExerciseDetailScreen: override failure stays in the sheet', async () => {
    const set = jest.spyOn(client.exerciseAPI, 'setTrackingType').mockRejectedValue(new Error('boom'))
    await load(catalog)
    await openLog('Weight and reps')
    await fireEvent.press(await screen.findByRole('radio', { name: 'Distance and time' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(set).toHaveBeenCalled())
    expect(await screen.findByText("Can't reach the server right now.")).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
  })

  it('ExerciseDetailScreen: a custom exercise changes it in its own form', async () => {
    await load({ ...customRow, tracking_type: 'weight_reps' })
    await fireEvent.press(screen.getByRole('button', { name: 'Exercise actions' }))
    await fireEvent.press(await screen.findByText('What you log: Weight and reps'))
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/workouts/exercise/5/edit'), { timeout: 2000 })
  })

  it('offers no tracking on a server that does not send the type', async () => {
    await load(base)
    expect(screen.queryByRole('button', { name: 'Exercise actions' })).toBeNull()
  })
})

describe('ExerciseDetailScreen name', () => {
  it('is the short one in the title, with the full one once under it, and no little figure', async () => {
    jest.spyOn(client.exerciseAPI, 'get').mockResolvedValue({ ...base, name: 'Barbell Bench Press - Medium Grip' })
    mockHistory()
    await render(<ExerciseDetailScreen backFallback="/workouts" />)
    expect(await screen.findByText('Barbell Bench Press')).toBeTruthy()
    expect(screen.getAllByText('Barbell Bench Press - Medium Grip')).toHaveLength(1)
    expect(screen.queryByTestId('small-figure')).toBeNull()
  })
})
