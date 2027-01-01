import { dayToInstant, foodInstant, utcOffsetMinutes, uuidV4, type FoodOutboxEntry, type LogOutboxEntry, type WeightOutboxEntry } from '@lyftr/shared'
import { peek } from '../components/mascot/peek'
import { useAuthStore, useLogOutbox, useServerStore } from './lyftr'
import { runQueuedSave, type QueuedSave } from './queuedSave'

// How a weigh-in or a food log is saved: written to the log outbox first, then the server
// gets the wait every queued save gets. The entry freezes what the person picked: the day
// (`logged_on`) and its instant never change after this, wherever the phone is when it uploads.
//
// `replaces` is "Edit and retry": the refused entry it came from. It is removed once the new
// one is held (or answered), and left alone when the save is refused again.
interface Common {
  day: string
  replaces?: string
}

const identity = () => {
  const userId = useAuthStore.getState().user?.id
  if (userId == null) throw new Error('not signed in')
  return { user_id: userId, server_url: useServerStore.getState().serverUrl }
}

const base = (day: string) => {
  const client_id = uuidV4()
  return { client_id, fields: { logged_at: dayToInstant(day), logged_on: day, client_id } }
}

const queued = () => ({ queued_at: new Date().toISOString(), attempts: 0, state: 'pending' as const })

async function save(entry: LogOutboxEntry, replaces?: string): Promise<QueuedSave<any>> {
  const outbox = useLogOutbox.getState()
  const saved = await runQueuedSave(outbox, entry)
  if (replaces && replaces !== entry.client_id) await outbox.remove(replaces).catch(() => {})
  return saved
}

/** `at` keeps the time of an entry that is being put back. */
export async function saveWeightLog({ weight, notes, day, replaces, at }: Common & { weight: number; notes?: string; at?: string }) {
  const made = base(day)
  const { client_id } = made
  // Today's weigh-in keeps the real time, which "this morning" and "at 7:10" are read from.
  const fields = { ...made.fields, logged_at: at ?? foodInstant(day) }
  const entry: WeightOutboxEntry = {
    ...queued(),
    kind: 'weight.log',
    client_id,
    ...identity(),
    payload: { weight, notes: notes?.trim() ?? '', ...fields },
  }
  const saved = await save(entry, replaces)
  // Not for an entry put back (`at`). He takes no number: it looks the same for every one.
  if (!at) peek('weighIn')
  return saved
}

export async function saveFoodLog({ food, meal, day, replaces, at: eaten }: Common & {
  food: Record<string, any>; meal: string
  /** When it was eaten, for an entry written again (Undo of a removal). */
  at?: string
}) {
  const { client_id, fields } = base(day)
  // The time of day too, and the offset it was taken at, frozen with the rest.
  const logged_at = eaten ?? foodInstant(day)
  const at = { ...fields, logged_at, tz_offset_minutes: utcOffsetMinutes(logged_at) }
  const entry: FoodOutboxEntry = {
    ...queued(),
    kind: 'food.log',
    client_id,
    ...identity(),
    payload: { name: food.name, ...food, meal, ...at },
  }
  return save(entry, replaces)
}
