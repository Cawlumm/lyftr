import cases from './cases/suggestedTargets.json'
import { runCases } from './cases/runner'
import { series } from './cases/series'

runCases(cases, series('suggestedTargets'))
