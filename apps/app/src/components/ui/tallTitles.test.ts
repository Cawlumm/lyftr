import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(__dirname, '../../..')
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
  f.isDirectory() ? files(join(dir, f.name)) : /\.tsx$/.test(f.name) && !/\.test\./.test(f.name) ? [join(dir, f.name)] : [])

// Android draws nothing below a text's own line, so a title on a tight one loses the tail of its g.
// From 56 up there are only figures, which have none.
it('gives every large title a line its letters fit on', () => {
  const tight = [join(ROOT, 'src'), join(ROOT, 'app')].flatMap(files).flatMap((file) =>
    readFileSync(file, 'utf8').split('\n').flatMap((line, i) =>
      /variant="(title|display)"|tabTitle|^ {2}(title|display): \[/.test(line)
        ? [...line.matchAll(/text-\[([\d.]+)px\] leading-\[([\d.]+)px\]/g)].filter((m) => Number(m[1]) < 56 && Number(m[2]) / Number(m[1]) < 1.18).map((m) => `${relative(ROOT, file)}:${i + 1} ${m[0]}`)
        : []))
  expect(tight).toEqual([])
})
