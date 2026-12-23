import { preloadPictures } from '../components/onboarding/preloadArt'
import { PLATE_PAGE } from '../components/workouts/gym/art'

// Native has every screen's code in the app already. See preloadRoutes.web.ts.
export const preloadSignIn = () => {}
export const preloadOnboarding = () => {}
export const preloadHome = () => {}
export const preloadWorkout = () => {}
export const preloadPlatePage = () => { void preloadPictures('gym', PLATE_PAGE) }
export const preloadFinish = () => {}
