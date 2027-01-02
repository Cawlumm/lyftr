// What he wears. Each thing is a picture of its own over him, cut like the picture under it. What
// there is of it: gear.generated.ts, written by scripts/mascot-art.py. Who wears what is not decided
// here.

/** The same names the goal pages use. */
export type GearId = 'headband' | 'belt' | 'medal' | 'patch' | 'bag'

/** The pictures of one pose or one drawn frame. `null`: the thing is out of sight there, nothing to lay over him. */
export type GearShot = Partial<Record<GearId, number | null>>

export interface GearData {
  /** From under to over. */
  order: readonly GearId[]
  poses: Record<string, GearShot>
  /** For each movement, what each of its frames wears; `null` where nothing is drawn for the frame. */
  moves: Record<string, readonly (GearShot | null)[]>
}

/** The pictures to lay over one shot, under to over; `null` when one of the things worn is not drawn for it. */
export function dress(shot: GearShot | null | undefined, worn: readonly GearId[], order: readonly GearId[]): number[] | null {
  if (!worn.length) return []
  if (!shot || worn.some((g) => shot[g] === undefined)) return null
  return order.flatMap((g) => {
    const picture = worn.includes(g) ? shot[g] : null
    return picture == null ? [] : [picture]
  })
}
