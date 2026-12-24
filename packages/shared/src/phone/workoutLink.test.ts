import cases from './cases/workoutLink.json'
import { runCases } from './cases/runner'
import { series } from './cases/series'

runCases(cases, series('workoutLink'))
