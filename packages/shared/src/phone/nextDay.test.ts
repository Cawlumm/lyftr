import cases from './cases/nextDay.json'
import { runCases } from './cases/runner'
import { series } from './cases/series'

runCases(cases, series('nextDay'))
