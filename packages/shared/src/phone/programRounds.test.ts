import cases from './cases/programRounds.json'
import { runCases } from './cases/runner'
import { series } from './cases/series'

runCases(cases, series('programRounds'))
