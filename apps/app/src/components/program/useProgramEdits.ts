import {
  applyProgramOp, editableProgram, sendProgramOp, splitProgramOp, undoOfProgramOp,
  type EditableProgram, type ProgramEditApi, type ProgramField, type ProgramOp,
} from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { useEditParts } from '../../lib/useEditParts'
import { useQueuedEdits } from '../../hooks/useQueuedEdits'

/** One program, read and changed; a field waits without signal, everything else needs it. */
export function useProgramEdits(id: number) {
  const { parts, ask } = useEditParts('program_edits')
  const edits = useQueuedEdits<EditableProgram, ProgramOp, ProgramField>('program', id, {
    read: async (held) => editableProgram(await client.programAPI.get(id), held),
    split: splitProgramOp,
    apply: applyProgramOp,
    send: (now, op, parts) => sendProgramOp(client.programAPI as ProgramEditApi, now, op, parts),
    undoOf: undoOfProgramOp,
    parts,
    ask,
  })
  return { ...edits, program: edits.doc }
}
