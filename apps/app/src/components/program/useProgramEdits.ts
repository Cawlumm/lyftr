import {
  applyProgramOp, editableProgram, sendProgramOp, undoOfProgramOp, type EditableProgram, type ProgramEditApi, type ProgramOp,
} from '@lyftr/shared'
import { client, useServerInfo } from '../../lib/lyftr'
import { createQueueStore, useQueuedEdits } from '../../hooks/useQueuedEdits'

const queues = createQueueStore<EditableProgram, ProgramOp>()
export const forgetProgramQueues = queues.clear

/** One program, read once and changed one part at a time; every change of it goes out in order. */
export function useProgramEdits(id: number) {
  const info = useServerInfo()
  const edits = useQueuedEdits<EditableProgram, ProgramOp>(queues, id, {
    read: async (held) => editableProgram(await client.programAPI.get(id), held),
    apply: applyProgramOp,
    send: (doc, op, parts) => sendProgramOp(client.programAPI as ProgramEditApi, doc, op, parts),
    undoOf: undoOfProgramOp,
    parts: !!info?.program_edits,
  })
  return { ...edits, program: edits.doc }
}
