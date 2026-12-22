import { editableProgram, undoOfProgramOp, type EditableProgram, type ProgramOp } from '@lyftr/shared'
import { client, useServerInfo } from '../../lib/lyftr'
import { useQueuedEdits } from '../../hooks/useQueuedEdits'

/** One program, read and changed one part at a time; every change of it goes out in order. */
export function useProgramEdits(id: number) {
  const info = useServerInfo()
  const edits = useQueuedEdits<EditableProgram, ProgramOp>('program', id, {
    read: async (held) => editableProgram(await client.programAPI.get(id), held),
    undoOf: undoOfProgramOp,
    parts: info ? !!info.program_edits : undefined,
  })
  return { ...edits, program: edits.doc }
}
