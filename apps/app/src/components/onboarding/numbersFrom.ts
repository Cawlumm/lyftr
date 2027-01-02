import { goals } from '../../shop/goals'

// Each line says no more than its page does, read 2026-12-30: ACSM 2009 (its summary) and 2026 for
// sets, reps and rest (backend/stores/starter_plans.json); Epley as utils/records.ts has it, with the
// formula in the paper's table; 4, 4 and 9 kcal as TargetsSheet adds them up.
export const NUMBERS = [
  { line: 'onboarding.how.fromSets', links: [['ACSM 2009', 'https://pubmed.ncbi.nlm.nih.gov/19204579/'], ['ACSM 2026', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823/']] },
  { line: 'onboarding.how.fromMax', links: [['Jiménez, De Paz 2008', 'https://www.redalyc.org/pdf/3010/301023501002.pdf']] },
  { line: 'onboarding.how.fromFood', links: [['USDA', 'https://www.nal.usda.gov/programs/fnic']] },
  { line: 'onboarding.how.fromBreak', links: [] },
  // Only where the goals are in the build.
  ...(goals ? [{ line: 'onboarding.how.fromGoals', links: [] } as const] : []),
] as const
