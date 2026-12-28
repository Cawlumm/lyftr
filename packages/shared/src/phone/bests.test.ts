import file from './cases/bests.json'
import { runCases, type CaseFile } from './cases/runner'
import { bestsOn } from './bests'
import type { Workout } from '../types'

runCases(file as unknown as CaseFile<{ date: string; locale?: string; workouts: Workout[] }, unknown>,
  ({ workouts, date }) => bestsOn(workouts, date, 1))
