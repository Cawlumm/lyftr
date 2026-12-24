import file from './cases/progressedTarget.json'
import { runCases } from './cases/runner'
import { progressedTarget, type Target } from './progressedTarget'

runCases(file, ({ current, logged }: { current: Target; logged: Target }) => progressedTarget(current, logged))
