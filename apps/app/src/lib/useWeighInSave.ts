import { useState } from 'react'
import { entryDay, todayStr, useAsyncAction, type WeightLog } from '@lyftr/shared'
import { useLogOutbox } from './lyftr'
import { saveWeightLog } from './saveLog'
import { replaceWeighIn, weighInOn } from './weighIn'

// A new weigh-in: the day is looked at first, and a taken one is asked about (WeighInAgain). With
// no answer from the server, today is saved like any other unless this phone knows it is taken:
// logging without a connection stays one press. Another day is said to be unchecked first.

/** How long a press waits for the look at a day: a weigh-in is one press. */
const LOOK_WAIT_MS = 2000

export interface WeighInDraft {
  day: string
  lbs: number
  notes?: string
  /** The time of an entry that is being put back. */
  at?: string
  /** "Edit and retry": the refused entry it came from. */
  replaces?: string
}

/** What is being asked. `first` is null where the day could not be checked. */
export interface WeighInQuestion {
  first: WeightLog | null
  draft: WeighInDraft
}

export function useWeighInSave({ onDone, failed }: {
  /** `log` is null where the weigh-in is on this phone and uploads itself. */
  onDone: (log: WeightLog | null, draft: WeighInDraft) => void
  failed: string
}) {
  const [question, setQuestion] = useState<WeighInQuestion | null>(null)
  const done = (log: WeightLog | null, draft: WeighInDraft) => {
    setQuestion(null)
    onDone(log, draft)
  }
  const save = useAsyncAction(async (draft: WeighInDraft) => {
    // Through the outbox: no answer in 4 s keeps it on the phone, uploads it later.
    const saved = await saveWeightLog({ weight: draft.lbs, notes: draft.notes, day: draft.day, at: draft.at, replaces: draft.replaces })
    done(saved.status === 'saved' ? saved.sent.result : null, draft)
  }, failed)
  const over = useAsyncAction(async (first: WeightLog, draft: WeighInDraft) => {
    const log = await replaceWeighIn(first, draft.lbs, draft.notes ?? '')
    if (draft.replaces) await useLogOutbox.getState().remove(draft.replaces).catch(() => {})
    done(log, draft)
  }, failed)
  // `shown` is the weigh-in the screen already stands on: its day needs no look.
  const look = useAsyncAction(async (draft: WeighInDraft, shown?: WeightLog | null) => {
    let first: WeightLog | null | undefined
    try {
      first = shown && entryDay(shown) === draft.day ? shown : await weighInOn(draft.day, { wait: LOOK_WAIT_MS })
    } catch {
      first = draft.day === todayStr() ? undefined : null
    }
    if (first === undefined) await save.run(draft)
    else setQuestion({ first, draft })
  }, failed)

  return {
    add: look.run,
    question,
    // One still waiting, or one never seen, is settled by the save itself: the server keeps one a day.
    confirm: () => {
      if (!question) return
      const { first, draft } = question
      void (first && first.id >= 0 ? over.run(first, draft) : save.run(draft))
    },
    busy: look.busy || save.busy || over.busy,
    error: save.error || over.error,
    reset: () => { save.reset(); over.reset(); setQuestion(null) },
  }
}
