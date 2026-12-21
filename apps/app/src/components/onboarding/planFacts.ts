import type { Program } from '@lyftr/shared'

export interface PlanFact {
  day: string
  exercise: string
}

// What the plan really holds, in the order its workout days come: one day's name and one of its
// exercises, `count` times. Days with no name or no named exercise are not used (never invented);
// when the plan has fewer days than facts wanted, the last day's exercises come round again.
// Empty when the plan has nothing to say, and the caller keeps its stage words.
export function planFacts(program: Program | null | undefined, count: number): PlanFact[] {
  const days = (program?.days ?? [])
    .filter((d) => !d.is_rest_day && d.name?.trim())
    .map((d) => ({ name: d.name!.trim(), exercises: (d.exercises ?? []).map((e) => e.exercise?.name?.trim()).filter((n): n is string => !!n) }))
    .filter((d) => d.exercises.length > 0)
  if (days.length === 0) return []
  const facts: PlanFact[] = []
  for (let i = 0; i < count; i++) {
    if (i < days.length) {
      facts.push({ day: days[i].name, exercise: days[i].exercises[0] })
    } else {
      const last = days[days.length - 1]
      facts.push({ day: last.name, exercise: last.exercises[(i - (days.length - 1)) % last.exercises.length] })
    }
  }
  return facts
}
