import file from './cases/lastTimes.json'
import { runCases, type CaseFile } from './cases/runner'
import { lastTimes } from './lastTimes'
import type { Workout } from '../types'

runCases(file as unknown as CaseFile<{ workouts: Workout[] }, unknown>, ({ workouts }) => lastTimes(workouts, 1))
