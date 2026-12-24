// The Jest half of the series cases: each step is one request, made here with the phone's
// functions, and the state after it is one line of text. backend/stores/phone_series_test.go makes
// the same requests through the server's handlers and writes the same lines.
import { phoneError } from '../../backend'
import type { Exercise, Program, ProgramSet } from '../../types'
import type { TrackingType } from '../../utils/trackingType'
import { programRound } from '../nextDay'
import {
  changeProgram, createProgram, programChangeAnswer, replaceProgram, unlinkDeletedProgram,
  type ChangeContext, type ProgramEdit, type ProgramRequest,
} from '../programChange'
import { programView, type ProgramDoc } from '../programDoc'
import { programRounds } from '../programRounds'
import { resolveSuggestions, stageSuggestions, type LoggedExercise } from '../suggestions'
import { workoutLink } from '../workoutLink'

export interface SeriesInput {
  exercises: string[] // "id|tracking type"
  steps: string[]
}

interface Workout {
  id: number
  started_at: string
  tz_offset_minutes?: number
  program_id?: number
  program_day_id?: number
  program_day_dropped?: boolean
  exercises?: LoggedExercise[]
}

interface Step {
  op: string
  program?: number
  workout?: number
  edit?: ProgramEdit
  request?: unknown
  accept?: number[]
  dismiss?: number[]
  days?: number
}

export type Rule = 'nextDay' | 'programRounds' | 'programChange' | 'suggestedTargets' | 'workoutLink'

function freeze(value: unknown): void {
  if (value === null || typeof value !== 'object') return
  Object.values(value).forEach(freeze)
  Object.freeze(value)
}

function newWorld(input: SeriesInput) {
  const types = new Map(input.exercises.map((e) => {
    const [id, type] = e.split('|')
    return [Number(id), type as TrackingType]
  }))
  const counters = { program: 0, workout: 0, day: 0, exercise: 0, set: 0 }
  let programs: ProgramDoc[] = []
  let workouts: Workout[] = []
  let now = Date.parse('2026-05-01T12:00:00.000Z')

  const context = (): ChangeContext => ({
    now: new Date(now).toISOString(),
    nextId: (kind) => ++counters[kind],
    trackingType: (id) => types.get(id)!,
    others: programs,
  })
  const find = (id?: number | null) => programs.find((p) => p.id === id)
  const exerciseOf = (id: number) => ({ id }) as Exercise
  const keep = (program: ProgramDoc) => {
    programs = programs.map((p) => (p.id === program.id ? program : p))
  }

  // Every change below makes new lists, so that a rule which changes what it is given throws.
  function run(step: Step) {
    const program = find(step.program)
    const gone = () => {
      if (!program) throw phoneError(404, 'PROGRAM_NOT_FOUND')
      return program
    }
    switch (step.op) {
      case 'create':
        programs = [...programs, createProgram(++counters.program, step.request as ProgramRequest, context())]
        return {}
      case 'replace': {
        const next = replaceProgram(gone(), workouts, step.request as ProgramRequest, context())
        keep(next.program)
        workouts = next.workouts
        return {}
      }
      case 'delete_program':
        workouts = unlinkDeletedProgram(gone(), workouts)
        programs = programs.filter((p) => p !== program)
        return {}
      case 'edit': {
        const next = changeProgram(gone(), workouts, step.edit!, context())
        keep(next.program)
        workouts = next.workouts
        return { change: programChangeAnswer(next.program, workouts, next.changedDayIds, exerciseOf) }
      }
      case 'workout': {
        const { program_id, program_day_id, ...body } = step.request as Workout
        const named = find(program_id)
        const staged = stageSuggestions(named, workouts, { program_id, exercises: body.exercises })
        workouts = [...workouts, { ...body, id: ++counters.workout, ...workoutLink({ program_id, program_day_id }, named) }]
        if (staged.program) keep(staged.program)
        return { progression: staged.progression }
      }
      case 'move':
      case 'no_offset':
      case 'delete_workout': {
        const found = workouts.find((w) => w.id === step.workout)
        if (!found) throw phoneError(404, 'WORKOUT_NOT_FOUND')
        if (step.op === 'delete_workout') workouts = workouts.filter((w) => w !== found)
        else {
          const changes = step.op === 'move' ? (step.request as Partial<Workout>) : { tz_offset_minutes: undefined }
          workouts = workouts.map((w) => (w === found ? { ...w, ...changes } : w))
        }
        return {}
      }
      case 'resolve':
        keep(resolveSuggestions(gone(), step.accept ?? [], step.dismiss ?? []))
        return {}
      case 'wait':
        now += step.days! * 86_400_000
        return {}
      default:
        throw new Error(`unknown step ${step.op}`)
    }
  }

  const view = (p: ProgramDoc): Program => programView(p, workouts, exerciseOf)
  const every = (of: (p: ProgramDoc) => string) => programs.map(of).join(' ; ')
  const links = () => [...workouts]
    .sort((a, b) => a.id - b.id)
    .map((w) => `w${w.id}=${w.program_id ?? 0}/${w.program_day_id ?? '-'}${w.program_day_dropped ? 'x' : ''}`)
    .join(' ')

  const probes: Record<Rule, (step: Step, result: ReturnType<typeof run>) => string> = {
    nextDay: () => every((p) => {
      const round = programRound(p, workouts)
      return `p${p.id} due=${round.current_day_index} done=${round.done_day_ids}`
    }),
    programRounds: () => every((p) => {
      let line = `p${p.id}`
      for (const page of [{ limit: 12, offset: 0 }, { limit: 1, offset: 1 }]) {
        const got = programRounds(p, workouts, page)
        if (page.offset > 0) line += ' | page2'
        for (const round of got.rounds) {
          const listed = round.workouts.map((w) => ` ${w.workout_id}/${w.program_day_id ?? '-'}@${w.day.slice(5)}`)
          line += ` [${round.began}${round.current ? ' now' : ''}${listed.join('')}]`
        }
        if (got.more) line += ' more'
      }
      return line
    }),
    programChange: (step, result) => {
      const out: string[] = []
      const c = result.change
      if (c) {
        out.push(`answer ${c.name}|${c.notes} due=${c.current_day_index} done=${c.done_day_ids} days=${c.day_ids} changed=${c.days.map((d) => `${d.id}:${d.order_index}`)}`)
      }
      const program = find(step.program) ?? (step.op === 'create' ? programs[programs.length - 1] : undefined)
      if (program) out.push(programLine(view(program)))
      return [...out, links()].join(' || ')
    },
    suggestedTargets: (_, result) => {
      const p = result.progression
      const staged = p ? [`staged ${p.count} p${p.program_id} ${p.program_name} pr=${!!p.is_pr}`] : []
      return [...staged, every((doc) => {
        let line = `p${doc.id}`
        for (const d of view(doc).days) {
          line += ';'
          for (const ex of d.exercises) ex.sets.forEach((s, i) => { line += ` ${setLine(i, s)}` })
        }
        return line
      })].join(' || ')
    },
    workoutLink: links,
  }

    // Each request comes a second after the last, and a refused one uses up no numbers: the
  // server's are given out in the transaction it rolls back.
  const step = (s: Step) => {
    now += 1000
    const before = { ...counters }
    freeze(programs)
    freeze(workouts)
    freeze(s)
    try {
      return run(s)
    } catch (e) {
      Object.assign(counters, before)
      throw e
    }
  }

  return { step, probes }
}

function setLine(at: number, s: ProgramSet): string {
  let line = `${s.id}:${s.target_reps}x${s.target_weight}`
  if (s.set_number !== at + 1) line += `#${s.set_number}`
  if (s.target_duration) line += `+${s.target_duration}s`
  if (s.target_distance) line += `+${s.target_distance}m`
  if (s.suggested_reps != null) line += `~${s.suggested_reps}x${s.suggested_weight}${s.suggested_is_pr ? '*' : ''}`
  return line
}

function programLine(p: Program): string {
  let line = `p${p.id} ${p.name}|${p.notes} ${p.created_at.slice(5, 19)} due=${p.current_day_index} done=${p.done_day_ids}`
  p.days.forEach((d, i) => {
    line += `;D${d.id} ${d.name}`
    if (d.order_index !== i) line += ` o${d.order_index}`
    if (d.is_rest_day) line += ' rest'
    if (d.client_id) line += ` c${d.client_id.slice(-4)}`
    d.exercises.forEach((ex, j) => {
      line += `,E${ex.id} x${ex.exercise_id} r${ex.rest_seconds} g${ex.superset_group ?? '-'}`
      if (ex.order_index !== j) line += ` o${ex.order_index}`
      if (ex.program_day_id !== d.id) line += ` d${ex.program_day_id}`
      if (ex.notes) line += ` ${ex.notes}`
      if (ex.client_id) line += ` c${ex.client_id.slice(-4)}`
      if (ex.sets.length > 20) line += ` ${ex.sets.length} sets`
      else ex.sets.forEach((s, k) => { line += ` ${setLine(k, s)}` })
    })
  })
  return line
}

/** The answers the rule's cases hold: a line a step, "=" for no change, "!CODE" for a refusal. */
export const series = (rule: Rule) => (input: SeriesInput): string[] => {
  const world = newWorld(input)
  let last = ''
  return input.steps.map((raw) => {
    const step = JSON.parse(raw) as Step
    let result: ReturnType<typeof world.step>
    try {
      result = world.step(step)
    } catch (e) {
      const response = (e as Partial<ReturnType<typeof phoneError>>).response
      if (!response) throw e
      const { code, params } = response.data
      return `!${code} ${response.status}${params ? ` ${JSON.stringify(params)}` : ''}`
    }
    const line = world.probes[rule](step, result)
    if (line === last) return '='
    last = line
    return line
  })
}
