// Finding an exercise of this account: for a move somebody is about to log, or one another phone logs.
import type { Exercise } from '@lyftr/shared'
import { client } from '../../lib/lyftr'

export const sameName = (a: string | undefined, b: string) => (a ?? '').trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()

/** The first of what the account lists for these words that `is` the one. */
export async function findListed(params: { q?: string; mine?: boolean; limit?: number }, is: (e: Exercise) => boolean): Promise<Exercise | undefined> {
  return ((await client.exerciseAPI.list({ limit: 50, ...params })) ?? []).find(is)
}
