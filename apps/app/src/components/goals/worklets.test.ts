import { frameAt, landing, through } from './walk'

// A phone runs these on its animation thread and closes the app where one is an ordinary function.
// A browser and jest run them either way, so only this mark, set by the build, tells them apart.
it.each(Object.entries({ landing, frameAt, through }))('%s may run on the animation thread', (_name, run) => {
  expect((run as unknown as { __workletHash?: number }).__workletHash).toEqual(expect.any(Number))
})
