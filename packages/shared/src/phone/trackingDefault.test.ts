import file from './cases/defaultTrackingType.json'
import { runCases } from './cases/runner'
import { defaultTrackingType } from './trackingDefault'

runCases(file, ({ category, slug }: { category: string; slug: string }) => defaultTrackingType(category, slug))
