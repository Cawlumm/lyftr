import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { Image, Platform } from 'react-native'
import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import type { Exercise } from '@lyftr/shared'
import { HowTo } from './HowTo'
import { ExerciseImage } from './ExerciseImage'
import { FirstTime } from './gym/FirstTime'
import { ExerciseThumb } from './superset/ExerciseThumb'

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

// A muscle the body does not have, and no figure: the photo is all the catalogue has for it.
const plain: Exercise = {
  id: 7, name: 'Odd One', muscle_group: 'other', secondary_muscles: [], category: 'strength', equipment: 'dumbbell', description: '',
  image_url: 'https://c.test/start.jpg', image_url_end: 'https://c.test/end.jpg',
}
const places = [
  ['a row', <ExerciseImage key="a" exercise={plain} url={plain.image_url} />],
  ['a workout list', <ExerciseThumb key="b" exercise={plain} url={plain.image_url} />],
  ['a first time', <FirstTime key="c" exercise={plain} weighted small={false} onPress={() => {}} />],
  ['How to', <HowTo key="d" exercise={plain} />],
] as const

afterEach(() => jest.restoreAllMocks())

describe.each(places)('the catalogue photo in %s', (_name, view) => {
  it('is never asked for on a phone, and a drawn thing stands there', async () => {
    const ahead = jest.spyOn(Image, 'prefetch')
    await render(view)
    expect(JSON.stringify(screen.toJSON())).not.toContain('c.test')
    expect(screen.container.queryAll((n) => n.type === 'Image').length).toBeGreaterThan(0)
    expect(ahead).not.toHaveBeenCalled()
  })
  it('still shows on the web', async () => {
    jest.replaceProperty(Platform, 'OS', 'web')
    await render(view)
    expect(JSON.stringify(screen.toJSON())).toContain('https://c.test/start.jpg')
  })
})

// `url={…image_url}` hands it to ExerciseImage or ExerciseThumb, which ask cataloguePhoto themselves.
it('no exercise screen reads the photo\'s address past cataloguePhoto', () => {
  const root = join(__dirname, '../..')
  const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.|components\/food\//.test(f))
  const past = files.flatMap((f) => readFileSync(join(root, f), 'utf8').split('\n')
    .filter((l) => /\bimage_url(_end)?\b/.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l))
    .filter((l) => /image_url/.test(l.replace(/cataloguePhoto\([^)]*\)/g, '').replace(/\b(url=\{|imageUrl: )[\w.?]*image_url\b/g, '')))
    .map((l) => `${f}: ${l.trim()}`))
  // It carries the address into a workout and draws nothing.
  expect(past.filter((l) => !l.startsWith('lib/startProgramDay.ts'))).toEqual([])
})
