// The shape of the starter plan's tables (starterPlans.json, a copy of the server's): which lifts share
// a role and what each asks of a person and a room. Read by the phone's builder and by the plan that
// adapts, so it lives beside neither.

export interface RolePick {
  name: string
  equipment: string
  /** What the equipment value does not say: a bench, or the rest of a gym. */
  /** 'bench' or 'gym'; a string, so the JSON file is a table as it is. */
  needs?: string
  seasoned?: boolean
  heavy?: boolean
  max?: number
  least?: number
}

export interface RoleSlot {
  compound?: boolean
  pull?: boolean
  mixed?: boolean
  trained: string[][]
  novice?: string[][]
}

export interface Roles {
  picks: Record<string, RolePick>
  slots: Record<string, RoleSlot>
}
