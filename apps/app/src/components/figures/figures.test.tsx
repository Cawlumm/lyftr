import { existsSync, readFileSync, statSync, readdirSync } from 'fs'
import { join } from 'path'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { i18n, type Exercise } from '@lyftr/shared'
import { ExerciseImage } from '../workouts/ExerciseImage'
import { ExerciseThumb } from '../workouts/superset/ExerciseThumb'
import { HowTo } from '../workouts/HowTo'
import { FirstTime } from '../workouts/gym/FirstTime'
import { client, useThemeStore } from '../../lib/lyftr'
import { MoveFigure } from '../goals/figures'
import { BY_UID, FIGURES } from './figures.generated'
import { figureFor } from './figureFor'
import { bodyMuscles } from './bodyMuscles'
import { BodyFigures } from './BodyPicture'
import { CANVAS, FOCUS, muscleAt, outlinesOf } from './bodyShapes'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: (effect: () => () => void) => { require('react').useEffect(effect, [effect]) } }))
let mockReduced = false
jest.mock('../../lib/useMotion', () => ({ useMotion: () => require('../../theme/motion').motionFor(mockReduced) }))
jest.mock('expo-image', () => {
  const { View } = require('react-native')
  return { Image: (props: object) => <View {...props} /> }
})

const catalogue: { id: string; slug: string; name: string }[] = JSON.parse(readFileSync(join(__dirname, '../../../assets/exercises.json'), 'utf8')).exercises
const pushups = catalogue.find((e) => e.slug === 'pushups')!
const exercise = (o: Partial<Exercise> = {}): Exercise => ({
  id: 7, uid: pushups.id, name: pushups.name, muscle_group: 'chest', secondary_muscles: [], category: 'strength', equipment: 'body-only', description: '', image_url: 'https://c.test/start.jpg', image_url_end: 'https://c.test/end.jpg', ...o,
})
const drawn = () => screen.queryByTestId('exercise-figure', { includeHiddenElements: true })
const photo = () => screen.container.queryAll((n) => n.type === 'Image' && !!n.props.source?.uri?.startsWith('https'))

beforeEach(async () => { mockReduced = false; await i18n.changeLanguage('en') })

describe('which exercise has a figure', () => {
  it('goes by the lasting catalogue id', () => {
    expect(figureFor(exercise())).toBe('pushups')
    expect(figureFor(exercise({ name: 'Flexiones' }))).toBe('pushups')
  })
  it('never goes by the name', () => {
    expect(figureFor(exercise({ uid: undefined }))).toBeUndefined()
    expect(figureFor(exercise({ uid: '11111111-2222-4333-8444-555555555555' }))).toBeUndefined()
    expect(figureFor(undefined)).toBeUndefined()
  })
  it('has one for every exercise a starter plan can pick', () => {
    const plans = readFileSync(join(__dirname, '../../../../../packages/shared/src/utils/starterPlans.json'), 'utf8')
    const slugs = catalogue.filter((e) => plans.includes(`"${e.slug}"`))
    expect(slugs).toHaveLength(142)
    expect(slugs.filter((e) => !BY_UID[e.id]).map((e) => e.slug)).toEqual([])
  })
  it('gives none to a person\'s own exercise', () => {
    expect(figureFor(exercise({ is_custom: true }))).toBeUndefined()
  })
  it('lists only exercises the catalogue has, each under its own id', () => {
    const other = Object.entries(BY_UID).flatMap(([uid, name]) => { const slug = catalogue.find((e) => e.id === uid)?.slug; return slug === name ? [] : [[slug, name]] })
    // The same exercise under a second name or on another make of machine. Never one side for both.
    expect(other).toEqual([
      ['ez-bar-skullcrusher', 'lying-triceps-press'],
      ['incline-push-up', 'bench_pushup'],
      ['leverage-chest-press', 'machine-bench-press'],
      ['leverage-shoulder-press', 'machine-shoulder-military-press'],
      ['machine-bicep-curl', 'machine-preacher-curls'],
      ['split-squat-with-dumbbells', 'bulgarian-split-squat'],
      ['triceps-overhead-extension-with-rope', 'cable-rope-overhead-triceps-extension'],
    ])
  })
})

// Every figure ships in the app, so it works with no network (founder, 2026-12-29).
it('all figures together stay under 45 MB', () => {
  const root = join(__dirname, '../../../assets/figures')
  expect(existsSync(root)).toBe(true)
  const size = ['', 'still', 'row'].flatMap((d) => readdirSync(join(root, d)).map((f) => statSync(join(root, d, f)))).reduce((n, s) => n + (s.isFile() ? s.size : 0), 0)
  expect(size).toBeLessThan(45_000_000)
})

// A loop that is see-through on expo-image 58 is a solid box on many iPhones from 59.0.3 on.
it('expo-image still draws a see-through AVIF loop on the iPhone', () => {
  const [major] = require('expo-image/package.json').version.split('.')
  // Do what docs/guides/dev-setup.md says under "Upgrading Expo", look at an iPhone, then raise this.
  expect(Number(major)).toBeLessThanOrEqual(58)
})

describe('lists show the still picture', () => {
  it('in a row, in place of the photo', async () => {
    await render(<ExerciseImage exercise={exercise()} url="https://c.test/start.jpg" />)
    expect(drawn()?.props.source).toBe(FIGURES.pushups.row)
    expect(drawn()?.props.autoplay).toBe(false)
    expect(photo()).toHaveLength(0)
  })
  it('in the workout\'s lists', async () => {
    await render(<ExerciseThumb exercise={exercise()} url="https://c.test/start.jpg" tag="A1" />)
    expect(drawn()?.props.source).toBe(FIGURES.pushups.row)
    expect(photo()).toHaveLength(0)
  })
  it('and the body where there is no figure, or it does not come', async () => {
    const { rerender } = await render(<ExerciseImage exercise={exercise({ uid: undefined })} url="https://c.test/start.jpg" />)
    expect(drawn()).toBeNull()
    expect(screen.getByTestId('body-front-chest')).toBeTruthy()
    expect(photo()).toHaveLength(0)
    await rerender(<ExerciseImage exercise={exercise()} url="https://c.test/start.jpg" />)
    await fireEvent(drawn()!, 'error')
    expect(drawn()).toBeNull()
    expect(screen.getByTestId('body-front-chest')).toBeTruthy()
  })
  it('but a person\'s own exercise keeps its photo', async () => {
    // React Native's jest FileReader cannot read a Blob built in node.
    const real = global.FileReader
    global.FileReader = class {
      result = 'data:image/png;base64,AAAA'
      onload?: () => void
      readAsDataURL() { setTimeout(() => this.onload?.(), 0) }
    } as never
    jest.spyOn(client.exerciseAPI, 'photo').mockResolvedValue(new Blob(['x'], { type: 'image/png' }))
    await render(<ExerciseImage exercise={exercise({ is_custom: true })} photo={{ exerciseId: 7, photoId: 'p1' }} />)
    const own = () => screen.container.queryAll((n) => n.type === 'Image' && !!n.props.source?.uri?.startsWith('data:image/png'))
    await waitFor(() => expect(own()).toHaveLength(1))
    expect(screen.queryByTestId('body-close-up')).toBeNull()
    global.FileReader = real
    jest.restoreAllMocks()
  })
})

describe('the body', () => {
  it('knows every muscle of the catalogue', () => {
    for (const e of catalogue as unknown as Exercise[]) {
      expect(bodyMuscles(e)?.main).toEqual([e.muscle_group])
      expect(bodyMuscles(e)?.also).toEqual([...new Set(e.secondary_muscles)].filter((m) => m !== e.muscle_group))
    }
  })
  it('takes a person\'s own words, and is not there for none', () => {
    expect(bodyMuscles({ muscle_group: 'Lower Back', secondary_muscles: ['anterior deltoid', 'zzz'] })).toEqual({ main: ['lower-back'], also: ['shoulders'] })
    expect(bodyMuscles({ muscle_group: '' })).toBeNull()
  })
  it('answers a tap with the muscle there, and with none on the head, a hand or beside it', () => {
    const hit = new Set<string>()
    for (const side of ['front', 'back'] as const) for (let x = 0; x < 1; x += 0.02) for (let y = 0; y < 1; y += 0.01) { const m = muscleAt(side, x, y); if (m) hit.add(m) }
    expect([...hit].sort()).toEqual(Object.keys(FOCUS).sort())
    expect(muscleAt('front', 0.4, 0.21)).toBe('chest')
    for (const [x, y] of [[0.5, 0.02], [0.02, 0.9], [0, 0], [1, 1], [-1, 2]]) expect(muscleAt('front', x, y)).toBeUndefined()
  })
  it('draws every muscle, on the side it is said to be seen best from', () => {
    for (const [muscle, { side, y }] of Object.entries(FOCUS)) {
      const ys = outlinesOf(side).filter((s) => s.muscle === muscle).flatMap((s) => s.points.map((c) => c[1]))
      const [, top, , height] = CANVAS[side]
      expect({ muscle, off: Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - top - y * height) < height * 0.02 }).toEqual({ muscle, off: true })
    }
  })
  it('colours the main muscle, those that help and the rest each its own way, in both themes', async () => {
    for (const mode of ['light', 'dark'] as const) {
      await act(() => useThemeStore.setState({ mode }))
      const { unmount } = await render(<BodyFigures exercise={{ muscle_group: 'glutes', secondary_muscles: ['hamstrings'] }} height={200} />)
      const fill = (m: string) => JSON.stringify(screen.getByTestId(`body-back-${m}`, { includeHiddenElements: true }).props.fill)
      expect(fill('glutes')).not.toBe(fill('hamstrings'))
      expect(screen.queryByTestId('body-back-lats', { includeHiddenElements: true })).toBeNull()
      await unmount()
    }
  })
  it('stands in the big picture\'s place in How to, without the small one below', async () => {
    await render(<HowTo exercise={exercise({ uid: undefined, secondary_muscles: ['triceps'] })} />)
    expect(screen.getAllByTestId('body-figures', { includeHiddenElements: true })).toHaveLength(1)
    expect(screen.getByLabelText(/Chest.*triceps/i)).toBeTruthy()
    expect(photo()).toHaveLength(0)
  })
})

describe('How to moves', () => {
  it('and stops at the first picture when it is pressed', async () => {
    await render(<HowTo exercise={exercise()} />)
    expect(drawn()?.props.source).toBe(FIGURES.pushups.moving)
    await fireEvent.press(screen.getByRole('button', { name: 'Pause the movement' }))
    expect(drawn()?.props.source).toBe(FIGURES.pushups.still)
    await fireEvent.press(screen.getByRole('button', { name: 'Play the movement' }))
    expect(drawn()?.props.source).toBe(FIGURES.pushups.moving)
  })
  it('not with Reduce Motion, and then has no button', async () => {
    mockReduced = true
    await render(<HowTo exercise={exercise()} />)
    expect(drawn()?.props.source).toBe(FIGURES.pushups.still)
    expect(screen.queryByRole('button', { name: /movement/ })).toBeNull()
  })
  it('without a photo as well', async () => {
    await render(<HowTo exercise={exercise({ image_url: undefined, image_url_end: undefined })} />)
    expect(drawn()).toBeTruthy()
  })
  it('on the card for a first time', async () => {
    await render(<FirstTime exercise={exercise()} weighted={false} small={false} onPress={() => {}} />)
    expect(drawn()?.props.source).toBe(FIGURES.pushups.moving)
  })
  it('for a move of the goal plans, by the same picture', async () => {
    await render(<MoveFigure move="floor_pushup" height={200} />)
    expect(screen.getByTestId('exercise-figure').props.source).toBe(FIGURES.pushups.moving)
    expect(screen.getByLabelText(/^Push-up/)).toBeTruthy()
  })
})
