import { emptyProgram, programRequest, type Program } from '@lyftr/shared'
import { client } from '../../lib/lyftr'

const untouched = (p: Program) => (p.days ?? []).every((d) => (d.exercises ?? []).length === 0)

// An empty plan for someone who brings their own: one day, nothing in it. A try whose answer was lost may
// have made it already, so an empty one that is there is opened instead of a second.
export async function emptyPlan(name: string): Promise<number> {
  const there = ((await client.programAPI.list({ limit: 100 })) ?? []).find((p) => p.name === name && untouched(p))
  if (there) return there.id
  return (await client.programAPI.create(programRequest(emptyProgram(name)))).id
}
