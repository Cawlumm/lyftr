// On the web each route's code is fetched the first time it opens. These fetch the next one while the
// person is still on the screen before it, so the move between the two is not cut by a blank page.
// They import the route files themselves: the same module, so the same download, never a second copy.
const quietly = (load: () => Promise<unknown>) => {
  // A download that fails is asked for again when the route opens, and says so there.
  load().catch(() => {})
}

export const preloadSignIn = () => {
  quietly(() => import('../../app/(auth)/register'))
  quietly(() => import('../../app/(auth)/login'))
}

export const preloadOnboarding = () => quietly(() => import('../../app/onboarding'))

export const preloadHome = () => {
  quietly(() => import('../../app/(tabs)/_layout'))
  quietly(() => import('../../app/(tabs)/index'))
  // The walk up the weight hill.
  quietly(async () => {
    const [{ WALK_FRAMES }, { preloadPictures }] = await Promise.all([import('../components/ui/brand/walkFrames'), import('../components/onboarding/preloadArt')])
    await preloadPictures('walk', WALK_FRAMES)
  })
}

// The running workout, fetched while the plan that starts it is on screen.
// The plate's pictures: the face, its signs and its shadow have to be there together.
export const preloadPlatePage = () => {
  quietly(async () => {
    const [{ PLATE_PAGE }, { preloadPictures }] = await Promise.all([import('../components/workouts/gym/art'), import('../components/onboarding/preloadArt')])
    await preloadPictures('gym', PLATE_PAGE)
  })
}

export const preloadWorkout = () => {
  preloadPlatePage()
  quietly(() => import('../../app/(tabs)/_layout'))
  quietly(() => import('../../app/(tabs)/workouts/_layout'))
  quietly(() => import('../../app/(tabs)/workouts/active'))
}

export const preloadFinish = () => {
  quietly(() => import('../../app/workout-done'))
  quietly(async () => {
    const [{ LIFT_FRAMES }, { preloadPictures }] = await Promise.all([import('../components/ui/brand/liftFrames'), import('../components/onboarding/preloadArt')])
    await preloadPictures('lift', LIFT_FRAMES)
  })
}
