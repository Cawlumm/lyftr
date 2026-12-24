import cases from './cases/programChange.json'
import { runCases } from './cases/runner'
import { series } from './cases/series'

runCases(cases, series('programChange'))
