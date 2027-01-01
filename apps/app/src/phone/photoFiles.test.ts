import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { photoFiles } from './photoFiles'

const mockDir = mkdtempSync(join(tmpdir(), 'lyftr-photos-'))
const mockMade = { fail: false }
beforeEach(() => { rmSync(mockDir, { recursive: true, force: true }); mkdirSync(mockDir); mockMade.fail = false })
afterAll(() => rmSync(mockDir, { recursive: true, force: true }))

// expo-file-system as far as it is used here, on a real folder.
jest.mock('expo-file-system', () => {
  const fs = jest.requireActual('fs')
  const path = jest.requireActual('path')
  const at = (parts: (string | { path: string })[]) => path.join(...parts.map((p) => (typeof p === 'string' ? p.replace('file://', '') : p.path)))
  class Entry {
    path: string
    constructor(...parts: (string | { path: string })[]) { this.path = at(parts) }
    get exists() { return fs.existsSync(this.path) }
    get uri() { return `file://${this.path}` }
    get name() { return path.basename(this.path) }
    delete() { fs.rmSync(this.path, { recursive: true }) }
  }
  class File extends Entry {
    async copy(to: Entry) { fs.copyFileSync(this.path, to.path) }
    async move(to: Entry) { if (fs.existsSync(to.path)) throw new Error('there already'); fs.renameSync(this.path, to.path) }
    write(text: string, { encoding }: { encoding: string }) { fs.writeFileSync(this.path, Buffer.from(text, encoding as never)) }
  }
  class Directory extends Entry {
    create() { fs.mkdirSync(this.path, { recursive: true }) }
    list() { return fs.readdirSync(this.path).map((n: string) => new File(this, n)) }
  }
  return { File, Directory, Paths: { get document() { return mockDir }, get cache() { return `${mockDir}/cache` } } }
})
jest.mock('../lib/photoModules', () => ({
  loadImageManipulator: async () => ({
    SaveFormat: { JPEG: 'jpeg' },
    ImageManipulator: {
      manipulate: (uri: string, size: object) => ({
        release: () => {},
        renderAsync: async () => ({
          release: () => {},
          saveAsync: async () => {
            if (mockMade.fail) throw new Error('no room')
            const to = `${mockDir}/small.jpg`
            jest.requireActual('fs').writeFileSync(to, `small of ${uri.split('/').pop()} ${JSON.stringify(size)}`)
            return { uri: `file://${to}` }
          },
        }),
      }),
    },
  }),
}))

const ID = '0123456789abcdef0123456789abcdef'
const OTHER = 'f'.repeat(32)
const inFolder = () => (existsSync(join(mockDir, 'lyftr-photos')) ? readdirSync(join(mockDir, 'lyftr-photos')).sort() : null)
const read = (uri: string | null) => readFileSync(uri!.replace('file://', ''), 'utf8')
const chosen = () => { writeFileSync(join(mockDir, 'chosen.jpg'), 'the picture'); return { uri: `file://${mockDir}/chosen.jpg` } }
const blob = (text: string) => ({ text }) as never
beforeAll(() => {
  global.FileReader = class {
    result = ''
    onload: () => void = () => {}
    readAsDataURL(data: { text: string }) { this.result = `data:image/jpeg;base64,${Buffer.from(data.text).toString('base64')}`; this.onload() }
  } as never
})

it('has nothing before there is a folder', async () => {
  expect(await photoFiles.ids()).toEqual([])
  expect(await photoFiles.find(ID, 'full')).toBeNull()
  await photoFiles.remove(ID)
  await photoFiles.clear()
  expect(inFolder()).toBeNull()
})

it('keeps a chosen picture in both sizes, and leaves the chosen one alone', async () => {
  await photoFiles.add(ID, chosen())
  expect(inFolder()).toEqual([`${ID}-thumb.jpg`, `${ID}.jpg`])
  expect(read(await photoFiles.find(ID, 'full'))).toBe('the picture')
  expect(read(await photoFiles.find(ID, 'thumb'))).toContain('small of chosen.jpg')
  expect(readdirSync(mockDir).sort()).toEqual(['chosen.jpg', 'lyftr-photos'])
  expect(photoFiles.part(ID)).toEqual({ uri: await photoFiles.find(ID, 'full'), name: 'photo.jpg', type: 'image/jpeg' })
})

it('keeps nothing when one of the two cannot be made', async () => {
  mockMade.fail = true
  await expect(photoFiles.add(ID, chosen())).rejects.toThrow('no room')
  expect(inFolder()).toEqual([])
})

it('keeps what came from the account, also twice, and removes one or all', async () => {
  await photoFiles.keep(ID, 'thumb', blob('one'))
  await photoFiles.keep(ID, 'thumb', blob('two'))
  await photoFiles.keep(OTHER, 'full', blob('three'))
  expect(read(await photoFiles.find(ID, 'thumb'))).toBe('two')
  expect(await photoFiles.find(ID, 'full')).toBeNull()
  expect((await photoFiles.ids()).sort()).toEqual([ID, OTHER])
  await photoFiles.remove(ID)
  expect(inFolder()).toEqual([`${OTHER}.jpg`])
  await photoFiles.clear()
  expect(inFolder()).toBeNull()
})

it('a half-written file counts as one of its photo, so it is swept with it', async () => {
  await photoFiles.keep(OTHER, 'full', blob('whole'))
  writeFileSync(join(mockDir, 'lyftr-photos', `${ID}-thumb.jpg.part`), 'half')
  expect((await photoFiles.ids()).sort()).toEqual([ID, OTHER])
  await photoFiles.remove(ID)
  expect(inFolder()).toEqual([`${OTHER}.jpg`])
})

it('clearing takes along what the picker left in the cache, and nothing else of it', async () => {
  for (const made of ['ImagePicker', 'ImageManipulator', 'fonts']) mkdirSync(join(mockDir, 'cache', made), { recursive: true })
  writeFileSync(join(mockDir, 'cache', 'ImagePicker', 'as-taken.jpg'), 'with its place')
  await photoFiles.clear()
  expect(readdirSync(join(mockDir, 'cache'))).toEqual(['fonts'])
})
