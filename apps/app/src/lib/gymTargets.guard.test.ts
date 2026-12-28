import { readFileSync } from 'fs'
import { join } from 'path'

// A rem is 14 on the phone, so h-11 is 38.5: these controls of the workout say their 44 in pixels.
it.each(['UnitSwitch', 'ExercisePage', 'SetBar'])('%s has no box sized in rem', (name) => {
  const source = readFileSync(join(__dirname, `../components/workouts/gym/${name}.tsx`), 'utf8')
  expect(source.match(/(?<![\w-])(min-)?[hw]-11(?![\w-])/g)).toBeNull()
})
