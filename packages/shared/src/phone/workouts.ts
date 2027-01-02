// Workouts on the phone (controllers/workouts.go, workout_edit.go, entrance.go). The rules are in
// their own files; this asks them, and stores what they answer.
import './marker'
import type { Backend } from '../backend'
import type { AddWorkoutSetRequest, ProgressionResult, Workout, WorkoutSets } from '../types'
import { utcOffsetMinutes } from '../utils/dateUtils'
import { stampWorkout, stampWorkoutInfo } from '../utils/stamp'
import { normaliseSupersets } from '../utils/supersets'
import { uuidV4 } from '../utils/uuid'
import type { PhoneContext } from './context'
import {
  answerSet, answerWorkout, freeUid, loggedWorkouts, pageSize, pageStart, programOf,
  sentBody, sentInstant, storedSets, storedWorkout, type StoredBlock, type StoredProgram, type StoredSet, type WorkoutDoc,
} from './documents'
import { refusal, refuseAs } from './errors'
import { exerciseBook, type ExerciseBook } from './exercises'
import { addedSetRefusal, isDay, normaliseWorkoutInfo, workoutInfoRefusal, workoutRefusal, workoutSetRefusal } from './limits'
import { bare, firstOffers, followSets, newOffers, offersOf, type Offer } from './offers'
import { retire, retired } from './retired'
import type { Doc, Reader, Writer } from './store'
import { stageSuggestions } from './suggestions'
import { workoutSummaries, workoutSummary, workoutHolds } from './summaries'
import { oldestFirst, ownDay, utcInstant } from './workoutDocs'
import { coveredDays, workoutLink } from './workoutLink'

const found = async (tx: Reader, id: number): Promise<Doc<WorkoutDoc>> => {
  const doc = await tx.byNumber<WorkoutDoc>('workout', id)
  if (!doc) throw refusal('WORKOUT_NOT_FOUND')
  return doc
}

const save = (tx: Writer, uid: string, body: WorkoutDoc) => {
  // The first weights it owns are what its sets say now.
  const next = body.offers ? { ...body, offers: followSets(body.offers, body.exercises) } : body
  return tx.put<WorkoutDoc>({ kind: 'workout', uid, day: ownDay(next), at: next.started_at, body: next })
}

const newSet = (tx: Writer, set: any, number: number): StoredSet => ({
  id: tx.nextNumber(),
  uid: uuidV4(),
  set_number: number,
  reps: set.reps ?? 0,
  weight: set.weight ?? 0,
  duration: set.duration ?? 0,
  distance: set.distance ?? 0,
  rpe: set.rpe ?? 0,
  is_warmup: !!set.is_warmup,
})

function newBlocks(tx: Writer, book: ExerciseBook, sent: any[] | undefined): StoredBlock[] {
  return normaliseSupersets((sent ?? []) as any[]).map((block, i) => ({
    id: tx.nextNumber(),
    uid: uuidV4(),
    exercise: book.byNumber(block.exercise_id).uid,
    order_index: i,
    notes: block.notes ?? '',
    rest_seconds: block.rest_seconds ?? 0,
    superset_group: block.superset_group ?? null,
    sets: ((block.sets ?? []) as any[]).map((s, j) => newSet(tx, s, j + 1)),
  }))
}

const answered = async (ctx: PhoneContext, tx: Reader, doc: Doc<WorkoutDoc>): Promise<Workout> =>
  answerWorkout(storedWorkout(doc, await exerciseBook(ctx, tx)))

const setsAnswer = (workoutId: number, block?: StoredBlock): WorkoutSets => ({
  workout_id: workoutId,
  workout_exercise_id: block?.id ?? 0,
  sets: (block?.sets ?? []).map(({ uid: _, ...set }) => answerSet({ ...set, workout_exercise_id: block!.id } as any)),
})

const copy = (body: WorkoutDoc): WorkoutDoc => JSON.parse(JSON.stringify(body))
const renumber = (sets: StoredSet[]) => sets.forEach((s, i) => { s.set_number = i + 1 })

export function workoutApi(ctx: PhoneContext): Backend['workoutAPI'] {
  // As the server's client: told after a change the store has kept.
  const changed = <T>(answer: T, id?: number): T => {
    try { ctx.onHistoryChanged(id) } catch { /* a listener's failure is not the call's */ }
    return answer
  }

  // One set of one workout, changed in place. `edit` answers the exercise touched.
  const editSets = async (id: number, edit: (body: WorkoutDoc, tx: Writer) => Promise<StoredBlock | undefined>) => {
    const answer = await ctx.write(async (tx) => {
      const doc = await found(tx, id)
      const body = copy(doc.body)
      const block = await edit(body, tx)
      if (JSON.stringify(body) !== JSON.stringify(doc.body)) await save(tx, doc.uid, body)
      return setsAnswer(id, block)
    })
    return changed(answer, id)
  }

  const blockOfSet = (body: WorkoutDoc, setId: number) => body.exercises.find((b) => b.sets.some((s) => s.id === setId))

  return {
    create: async (data) => {
      const body = sentBody(stampWorkout(data))
      refuseAs(workoutRefusal(body))
      const made = await ctx.write(async (tx): Promise<Workout> => {
        const clientId: string | undefined = body.client_id || undefined
        if (clientId) {
          // Before the exercises are looked at, as the server: a retry is answered whatever has
          // happened to them since.
          const held = await tx.get<WorkoutDoc>(clientId, { deleted: true })
          if (held?.kind === 'workout') {
            if (held.deleted_at) throw refusal('WORKOUT_DELETED')
            return answered(ctx, tx, held)
          }
          // The id was taken by something that is no workout, so the workout is under another uid.
          const saved = held && (await ctx.workouts(tx)).find((d) => d.body.client_id === clientId)
          if (saved) return answered(ctx, tx, saved)
        }
        const book = await exerciseBook(ctx, tx)
        refuseAs(workoutRefusal(body, { known: book.known }))
        const at = ctx.now().toISOString()
        const startedAt = sentInstant(body.started_at) ?? utcInstant(at)

        // The program the request names, its suggestions and the day the workout keeps.
        const held = body.program_id == null ? null : await tx.byNumber<StoredProgram>('program', body.program_id)
        // Deleted elsewhere since the workout was begun: named all the same, as on every other phone.
        const gone = held || body.program_id == null ? null
          : (await tx.list<StoredProgram>('program', { deleted: true })).find((d) => d.n === body.program_id)
        const before = offersOf(held ? await ctx.workouts(tx) : [])
        const program = held ? programOf(held, book, before) : undefined
        const links = workoutLink(body, program)
        const days = held ? [...held.body.days, ...held.body.removed_days] : []
        const day = days.find((d) => d.id === links.program_day_id)
        const covered = coveredDays(body, links, program)
        let progression: ProgressionResult | null = null
        let offers: Offer[] = []
        if (held) {
          const logged = (await loggedWorkouts(ctx, tx, book)) as never
          // Told: what is better than what waits. Kept: what beat the target.
          progression = stageSuggestions(program, logged, body).progression
          const kept = stageSuggestions(bare(program!), logged, body)
          offers = newOffers(kept.program!, storedSets(held), before, at)
        }

        const blocks = newBlocks(tx, book, body.exercises)
        if (held) offers = [...firstOffers(normaliseSupersets((body.exercises ?? []) as any[]), blocks, storedSets(held), before, at), ...offers]

        const doc = await save(tx, await freeUid(tx, clientId), {
          name: body.name,
          notes: body.notes ?? '',
          duration: body.duration ?? 0,
          started_at: startedAt,
          tz_offset_minutes: body.tz_offset_minutes ?? utcOffsetMinutes(startedAt),
          created_at: utcInstant(at),
          ...links,
          ...(held && links.program_id != null && { program_uid: held.uid }),
          ...(gone && { program_uid: gone.uid }),
          ...(day && links.program_day_id != null && { program_day_uid: day.uid }),
          ...(covered.length > 0 && { covered_day_ids: covered, covered_day_uids: covered.map((n) => days.find((d) => d.id === n)!.uid) }),
          ...(clientId && { client_id: clientId }),
          ...(offers.length > 0 && { offers }),
          exercises: blocks,
        })
        const saved = answerWorkout(storedWorkout(doc, book))
        return progression ? { ...saved, progression } : saved
      })
      return changed(made)
    },

    get: (id) => ctx.read(async (tx) => answered(ctx, tx, await found(tx, id))),

    list: (params) => ctx.read(async (tx) => {
      const limit = pageSize(params?.limit, 20, 100, 20)
      const start = pageStart(params?.offset)
      const book = await exerciseBook(ctx, tx)
      const q = params?.q
      return (await ctx.workouts(tx))
        .map((d) => storedWorkout(d, book))
        .filter((w) => !q || workoutHolds(w, q))
        .sort((a, b) => oldestFirst(b, a))
        .slice(start, start + limit)
        .map(answerWorkout)
    }),

    summaries: async (params = {}) => {
      if (params.from && !isDay(params.from)) throw refusal('INVALID_FROM_DATE')
      if (params.to && !isDay(params.to)) throw refusal('INVALID_TO_DATE')
      if (params.before && !isDay(params.before)) throw refusal('INVALID_DATE')
      return ctx.read(async (tx) => workoutSummaries(await loggedWorkouts(ctx, tx), {
        ...params, limit: pageSize(params.limit, 50, 400, 400),
      }))
    },

    summary: (id) => ctx.read(async (tx) => {
      const summary = workoutSummary(await loggedWorkouts(ctx, tx), id)
      if (!summary) throw refusal('WORKOUT_NOT_FOUND')
      return summary
    }),

    delete: async (id) => {
      await ctx.write(async (tx) => tx.delete((await found(tx, id)).uid))
      changed(undefined, id)
    },

    update: async (id, data) => {
      const body = sentBody(stampWorkout(data))
      refuseAs(workoutRefusal(body, { update: true }))
      const answer = await ctx.write(async (tx) => {
        const book = await exerciseBook(ctx, tx)
        refuseAs(workoutRefusal(body, { update: true, known: book.known }))
        const doc = await found(tx, id)
        // Without a start the stored moment and its offset stay.
        const startedAt = sentInstant(body.started_at)
        // The rows are replaced, so a set added on its own must stay gone to a late retry.
        await retire(tx, doc.body.exercises.flatMap((b) => b.sets).map((s) => s.client_id))
        const next = await save(tx, doc.uid, {
          ...doc.body,
          name: body.name,
          notes: body.notes ?? '',
          duration: body.duration ?? 0,
          ...(startedAt && {
            started_at: startedAt,
            tz_offset_minutes: body.tz_offset_minutes ?? utcOffsetMinutes(startedAt),
          }),
          exercises: newBlocks(tx, book, body.exercises),
        })
        return answerWorkout(storedWorkout(next, book))
      })
      return changed(answer, id)
    },

    updateInfo: async (id, data) => {
      const body = sentBody(stampWorkoutInfo(data))
      refuseAs(workoutInfoRefusal(body))
      const answer = await ctx.write(async (tx) => {
        const doc = await found(tx, id)
        const startedAt = sentInstant(body.started_at)
        const { name } = normaliseWorkoutInfo(body)
        const next = await save(tx, doc.uid, {
          ...doc.body,
          ...(name != null && { name }),
          ...(body.notes != null && { notes: body.notes }),
          ...(body.duration != null && { duration: body.duration }),
          ...(startedAt && {
            started_at: startedAt,
            tz_offset_minutes: body.tz_offset_minutes ?? utcOffsetMinutes(startedAt),
          }),
        })
        const { exercises: _, ...info } = await answered(ctx, tx, next)
        return info
      })
      return changed(answer, id)
    },

    addSet: async (id, blockId, data: AddWorkoutSetRequest) => {
      const body = sentBody(data)
      refuseAs(addedSetRefusal(body))
      return editSets(id, async (doc, tx) => {
        const block = doc.exercises.find((b) => b.id === blockId)
        if (!block) throw refusal('ENTRY_NOT_FOUND')
        const clientId: string | undefined = body.client_id || undefined
        if (clientId && (block.sets.some((s) => s.client_id === clientId) || (await retired(tx, clientId)))) return block
        refuseAs(addedSetRefusal(body, doc.exercises.reduce((n, b) => n + b.sets.length, 0)))
        const place = body.set_number > 0 && body.set_number <= block.sets.length ? body.set_number - 1 : block.sets.length
        block.sets.splice(place, 0, { ...newSet(tx, body, 0), ...(clientId && { client_id: clientId }) })
        renumber(block.sets)
        return block
      })
    },

    updateSet: async (id, setId, data) => {
      const body = sentBody(data)
      refuseAs(workoutSetRefusal(body))
      return editSets(id, async (doc) => {
        const block = blockOfSet(doc, setId)
        if (!block) throw refusal('ENTRY_NOT_FOUND')
        const set = block.sets.find((s) => s.id === setId)!
        for (const key of ['reps', 'weight', 'duration', 'distance', 'rpe', 'is_warmup'] as const) {
          if (body[key] != null) (set as any)[key] = body[key]
        }
        return block
      })
    },

    // One already gone is no error: the answer then names no exercise. The exercise stays when its
    // last set goes, so that the removal can be undone.
    removeSet: (id, setId) => editSets(id, async (doc, tx) => {
      const block = blockOfSet(doc, setId)
      if (!block) return undefined
      await retire(tx, block.sets.filter((s) => s.id === setId).map((s) => s.client_id))
      block.sets = block.sets.filter((s) => s.id !== setId)
      renumber(block.sets)
      return block
    }),
  }
}
