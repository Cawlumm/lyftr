import { FIRST_WORKOUTS, lifterStage, NEW_LIFTER_WORKOUTS } from './lifterStage'

describe('lifterStage', () => {
  it('a new lifter\'s first workout gets everything', () => {
    expect(lifterStage('new', 0)).toEqual({ newLifter: true, firstWorkout: true, firstWorkouts: true, guided: true, howToOpen: true })
  })

  it('folds the how-to from the second, and lets go of the one-at-a-time list after the first few', () => {
    expect(lifterStage('new', 1)).toMatchObject({ guided: true, howToOpen: false })
    expect(lifterStage('new', FIRST_WORKOUTS)).toMatchObject({ newLifter: true, firstWorkouts: false, guided: false })
    expect(lifterStage('new', NEW_LIFTER_WORKOUTS)).toMatchObject({ newLifter: false })
  })

  it.each(['some', 'experienced'])('%s: a first workout, without the beginner\'s help', (experience) => {
    expect(lifterStage(experience, 0)).toEqual({ newLifter: false, firstWorkout: true, firstWorkouts: true, guided: false, howToOpen: false })
  })

  it('no answer counts as new only while the workouts are few', () => {
    expect(lifterStage('', 0)).toMatchObject({ newLifter: true, howToOpen: true })
    expect(lifterStage(undefined, FIRST_WORKOUTS)).toMatchObject({ newLifter: false, firstWorkouts: false })
  })

  it('unknown history claims no first workout, and helps only someone who said they are new', () => {
    expect(lifterStage('new', null)).toEqual({ newLifter: true, firstWorkout: false, firstWorkouts: false, guided: true, howToOpen: true })
    for (const e of ['', 'some', 'experienced', undefined]) {
      expect(lifterStage(e, null)).toEqual({ newLifter: false, firstWorkout: false, firstWorkouts: false, guided: false, howToOpen: false })
    }
  })
})
