import {
  applyProgramOp, editableProgram, sendProgramOp, splitProgramOp, undoOfProgramOp,
  type EditableProgram, type ProgramEditApi, type ProgramField, type ProgramOp,
} from '@lyftr/shared'
import { client, useServerInfo } from '../../lib/lyftr'
import { useQueuedEdits } from '../../hooks/useQueuedEdits'

/** One program, read and changed; a field waits without signal, everything else needs it. */
export function useProgramEdits(id: number) {
  const info = useServerInfo()
  const edits = useQueuedEdits<EditableProgram, ProgramOp, ProgramField>('program', id, {
    read: async () => editableProgram(await client.programAPI.get(id)),
    split: splitProgramOp,
    apply: applyProgramOp,
    send: (now, op, parts) => sendProgramOp(client.programAPI as ProgramEditApi, now, op, parts),
    undoOf: undoOfProgramOp,
    parts: info ? !!info.program_edits : undefined,
  })
  return { ...edits, program: edits.doc }
}
