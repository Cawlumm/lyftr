// Programs on the phone (controllers/programs.go, program_edit.go). programChange.ts and its
// neighbours hold the rules; this reads, asks them, and stores the program and the workouts they
// answer, in one write.
import './marker'
import type { Backend } from '../backend'
import type { Program, ProgramChange } from '../types'
import type { TrackingType } from '../utils/trackingType'
import type { PhoneContext } from './context'
import {
  loggedWorkouts, nameHas, pageSize, pageStart, programOf, saveLinks, saveProgram, sentBody, storedWorkout,
  type PhoneWorkout, type StoredProgram,
} from './documents'
import { refusal, refuseAs } from './errors'
import { exerciseBook, type ExerciseBook } from './exercises'
import {
  addedDayRefusal, addedExercisesRefusal, programDayOrderRefusal, programExerciseOrderRefusal,
  programExerciseRefusal, programRefusal, settingsRefusal, type Refusal,
} from './limits'
import {
  changeProgram, createProgram, programChangeAnswer, replaceProgram, unlinkDeletedProgram,
  type ChangeContext, type ProgramEdit,
} from './programChange'
import { programView, type ProgramDoc } from './programDoc'
import { programRounds } from './programRounds'
import { goneProgramRows, retireProgramRows } from './retired'
import { buildStarterPlan, type CatalogExercise } from './starterPlan'
import type { Doc, Reader, Writer } from './store'
import { resolveSuggestions } from './suggestions'
import { utcInstant } from './workoutDocs'

const found = async (tx: Reader, id: number): Promise<Doc<StoredProgram>> => {
  const doc = await tx.byNumber<StoredProgram>('program', id)
  if (!doc) throw refusal('PROGRAM_NOT_FOUND')
  return doc
}

const view = (doc: Doc<StoredProgram>, book: ExerciseBook, workouts: PhoneWorkout[]): Program =>
  programView(programOf(doc, book), workouts, book.byNumber)

/** Every other program, and one holding only what went with deleted ones. */
async function others(tx: Reader, book: ExerciseBook, except?: string): Promise<ProgramDoc[]> {
  const kept = (await tx.list<StoredProgram>('program')).filter((d) => d.uid !== except).map((d) => programOf(d, book))
  const gone: ProgramDoc = {
    id: -1, name: '', notes: '', created_at: '', days: [], removed_days: [], gone_client_ids: await goneProgramRows(tx),
  }
  return [...kept, gone]
}

export function programApi(ctx: PhoneContext): Backend['programAPI'] {
  const rules = (tx: Writer, book: ExerciseBook, now = ctx.now().toISOString()): ChangeContext => ({
    now,
    nextId: () => tx.nextNumber(),
    trackingType: (id) => book.byNumber(id).tracking_type as TrackingType,
  })

  // A new program, as POST /programs and a starter plan are saved.
  const add = async (tx: Writer, book: ExerciseBook, request: Parameters<typeof createProgram>[1], clientId?: string) => {
    // The store numbers the program as it writes it.
    const program = createProgram(0, request, rules(tx, book, utcInstant(ctx.now().toISOString())))
    const doc = await saveProgram(tx, book, program, null, clientId)
    return view(doc, book, await loggedWorkouts(ctx, tx, book))
  }

  // What a change of one program does to it and to the workouts that name it.
  const rewrite = async (
    tx: Writer, book: ExerciseBook, held: Doc<StoredProgram>,
    change: (program: ProgramDoc, workouts: PhoneWorkout[]) => { program: ProgramDoc; workouts: PhoneWorkout[] },
  ) => {
    const docs = await ctx.workouts(tx)
    const before = docs.map((d) => storedWorkout(d, book))
    const after = change(programOf(held, book), before)
    const doc = await saveProgram(tx, book, after.program, held)
    await saveLinks(tx, docs, before, after.workouts)
    return { doc, program: after.program, workouts: after.workouts }
  }

  // One part of a program. `refuse` is the server's look at the body, before the program's.
  const part = (
    id: number, edit: ProgramEdit, refuse?: (known: ReadonlySet<number>) => Refusal | null,
  ): Promise<ProgramChange> => ctx.write(async (tx) => {
    const book = await exerciseBook(ctx, tx)
    if (refuse) refuseAs(refuse(book.known))
    const held = await found(tx, id)
    const cc = { ...rules(tx, book), others: await others(tx, book, held.uid) }
    let changed: number[] = []
    const after = await rewrite(tx, book, held, (program, workouts) => {
      const answer = changeProgram(program, workouts, edit, cc)
      changed = answer.changedDayIds
      return answer
    })
    return programChangeAnswer(after.program, after.workouts, changed, book.byNumber)
  })

  return {
    list: (params) => ctx.read(async (tx) => {
      const limit = pageSize(params?.limit, 20, 100, 20)
      const start = pageStart(params?.offset)
      const book = await exerciseBook(ctx, tx)
      const workouts = await loggedWorkouts(ctx, tx, book)
      return (await tx.list<StoredProgram>('program'))
        .filter((d) => nameHas(d.body.name, params?.q))
        .sort((a, b) => Date.parse(b.body.created_at) - Date.parse(a.body.created_at) || b.n - a.n)
        .slice(start, start + limit)
        .map((d) => view(d, book, workouts))
    }),

    get: (id) => ctx.read(async (tx) => {
      const doc = await found(tx, id)
      const book = await exerciseBook(ctx, tx)
      return view(doc, book, await loggedWorkouts(ctx, tx, book))
    }),

    rounds: (id, params) => ctx.read(async (tx) => {
      const doc = await found(tx, id)
      const book = await exerciseBook(ctx, tx)
      return programRounds(programOf(doc, book), await loggedWorkouts(ctx, tx, book), {
        limit: pageSize(params?.limit, 12, 52, 52), offset: pageStart(params?.offset),
      })
    }),

    create: async (data) => {
      const body = sentBody(data)
      refuseAs(programRefusal(body))
      return ctx.write(async (tx) => {
        const book = await exerciseBook(ctx, tx)
        refuseAs(programRefusal(body, book.known))
        return add(tx, book, body)
      })
    },

    update: async (id, data) => {
      const body = sentBody(data)
      refuseAs(programRefusal(body))
      return ctx.write(async (tx) => {
        const book = await exerciseBook(ctx, tx)
        refuseAs(programRefusal(body, book.known))
        const held = await found(tx, id)
        const { doc, workouts } = await rewrite(tx, book, held, (program, before) =>
          replaceProgram(program, before, body, rules(tx, book)))
        return view(doc, book, workouts)
      })
    },

    delete: (id) => ctx.write(async (tx) => {
      const held = await found(tx, id)
      const book = await exerciseBook(ctx, tx)
      const program = programOf(held, book)
      const docs = await ctx.workouts(tx)
      const before = docs.map((d) => storedWorkout(d, book))
      await saveLinks(tx, docs, before, unlinkDeletedProgram(program, before))
      await retireProgramRows(tx, program.gone_client_ids)
      await tx.delete(held.uid)
    }),

    createStarter: async (data) => {
      const answers = sentBody(data)
      if (!answers.client_id) throw refusal('VALIDATION_FAILED')
      // The rules for an id and for gear, asked where they already stand.
      refuseAs(addedDayRefusal({ client_id: answers.client_id }))
      refuseAs(settingsRefusal({ equipment: answers.equipment ?? [] }))
      return ctx.write(async (tx) => {
        const book = await exerciseBook(ctx, tx)
        const made = (await tx.list<StoredProgram>('program')).find((d) => d.body.client_id === answers.client_id)
        if (made) return view(made, book, await loggedWorkouts(ctx, tx, book))
        // The bundled list under its English names, which the plan's picks are written in; a
        // person's own are never picked.
        const list: CatalogExercise[] = ctx.catalogue.map((e) => ({
          id: e.n, slug: e.slug, name: e.name, equipment: e.equipment, hidden: e.hidden,
          tracking_type: book.byNumber(e.n).tracking_type as TrackingType,
        }))
        const plan = buildStarterPlan(answers, list, ctx.locale())
        if (!plan) throw refusal('STARTER_UNAVAILABLE')
        return add(tx, book, plan, answers.client_id)
      })
    },

    resolveSuggestions: async (id, data) => {
      const { accept = [], dismiss = [] } = sentBody(data)
      return ctx.write(async (tx) => {
        const book = await exerciseBook(ctx, tx)
        const held = await found(tx, id)
        const doc = await saveProgram(tx, book, resolveSuggestions(programOf(held, book), accept ?? [], dismiss ?? []), held)
        return view(doc, book, await loggedWorkouts(ctx, tx, book))
      })
    },

    updateInfo: async (id, data) => part(id, { type: 'updateInfo', ...sentBody(data) }),
    orderDays: async (id, ids) => {
      const body = sentBody({ ids })
      return part(id, { type: 'orderDays', ids: body.ids }, () => programDayOrderRefusal(body))
    },
    addDay: async (id, data) => {
      const body = sentBody(data)
      return part(id, { type: 'addDay', data: body }, () => addedDayRefusal(body))
    },
    updateDay: async (id, dayId, data) => part(id, { ...sentBody(data), type: 'updateDay', dayId }),
    removeDay: (id, dayId) => part(id, { type: 'removeDay', dayId }),
    restoreDay: (id, dayId) => part(id, { type: 'restoreDay', dayId }),
    addExercises: async (id, dayId, data) => {
      const body = sentBody(data)
      return part(id, { type: 'addExercises', dayId, data: body }, (known) => addedExercisesRefusal(body, known))
    },
    updateExercise: async (id, dayId, rowId, data) => {
      const body = sentBody(data)
      return part(id, { type: 'updateExercise', dayId, rowId, data: body }, (known) => programExerciseRefusal(body, known))
    },
    removeExercise: (id, dayId, rowId) => part(id, { type: 'removeExercise', dayId, rowId }),
    restoreExercise: (id, dayId, rowId) => part(id, { type: 'restoreExercise', dayId, rowId }),
    orderExercises: async (id, dayId, exercises) => {
      const body = sentBody({ exercises })
      return part(id, { type: 'orderExercises', dayId, exercises: body.exercises }, () => programExerciseOrderRefusal(body))
    },
  }
}
