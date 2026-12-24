import file from './cases/foodLists.json'
import { runFoodSteps, type FoodStep } from './cases/foodSteps'
import { runCases, type CaseFile } from './cases/runner'

runCases(file as unknown as CaseFile<{ actions: FoodStep[] }, unknown>, runFoodSteps)
