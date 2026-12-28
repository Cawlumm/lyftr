import { patchSnapshot, type ActivitySnapshot, type NativeSnapshot } from '../utils/activitySnapshot'
import { remoteActionId, type RemoteAction } from '../utils/remoteActions'
import type { ActivityNative } from '../utils/activitySync'

const HOURS_8 = 8 * 3600 * 1000

// Field by field, whatever the order of the keys; a field that is absent equals one that is undefined.
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)]))
      : v
const sameJson = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))

// Whether every button of one card does to the other what it says.
const sameButtons = (a: ActivitySnapshot, b: NativeSnapshot) =>
  a.session_id === b.session_id && a.finished === b.finished && a.current?.set_uid === b.current?.set_uid
  && a.rest?.rest_id === b.rest?.rest_id && a.last_done?.log_id === b.last_done?.log_id

// The native half of the Live Activity, written out in TypeScript: a log, a snapshot and the rule
// for a press. apps/app/modules/workout-activity/ios/ActivityStore.swift is the same rule, and the
// macOS runner puts it through the same cases. Here it stands in for native in the tests.
export function createNativeActivityModel(published: NativeSnapshot | null = null) {
  let snapshot = published
  let log: RemoteAction[] = []
  // Never goes back, also not when a workout ends: an action id must not come twice.
  let seq = published?.seq ?? 0
  const events: string[] = []
  // When the last press that changes the buttons was taken (done, skip, undo): a press within
  // half a second after it is dropped.
  let settledAt: number | null = null
  // Whether this process has told a picture yet: only its first may keep a rest that has run out.
  let hasPublished = false
  const model = {
    get snapshot() { return snapshot },
    get log() { return log },
    events,
    // A button is pressed. True when the press was written down.
    press(kind: RemoteAction['kind'], sessionId: string, renderSeq: number, at: number): boolean {
      if (!snapshot || snapshot.finished || snapshot.session_id !== sessionId || snapshot.seq !== renderSeq) return false
      if (at > snapshot.started_at + HOURS_8) return false
      if (settledAt != null && at >= settledAt && at - settledAt < 500) return false
      const base = { id: remoteActionId(sessionId, renderSeq, kind), seq: renderSeq, session_id: sessionId, base_rev: snapshot.rev, at }
      let action: RemoteAction
      if (kind === 'set_done') {
        if (!snapshot.current?.can_log) return false
        action = { ...base, kind, set_uid: snapshot.current.set_uid }
      } else if (kind === 'undo') {
        if (!snapshot.last_done) return false
        action = { ...base, kind, log_id: snapshot.last_done.log_id }
      } else {
        const rest = snapshot.rest
        // Also after the rest has run out: the buttons are still on the card then.
        if (!rest || rest.ends_at == null) return false
        action = kind === 'rest_add'
          ? { ...base, kind, rest_id: rest.rest_id, delta_sec: snapshot.rest_step_sec, set_uid: rest.after_set_uid, rest_ends_at: rest.ends_at, rest_duration_sec: rest.duration_sec }
          : { ...base, kind, rest_id: rest.rest_id }
      }
      log = [...log, action]
      events.push('append')
      snapshot = patchSnapshot(snapshot, action)
      if (kind !== 'rest_add') settledAt = at
      seq = snapshot.seq
      events.push('update')
      return true
    },
    publishNow(next: ActivitySnapshot, ackedSeq: number, at: number = Date.now()): void {
      const before = log.length
      log = log.filter((a) => a.seq > ackedSeq)
      // This picture is JavaScript's answer to presses.
      const answers = log.length !== before
      const first = !hasPublished
      hasPublished = true
      // A snapshot that names no choice for the end of a rest keeps the one native has: a start
      // of the app that has not read it yet must not switch an alert back on.
      const keptAlert = next.rest_alert ?? (snapshot?.session_id === next.session_id ? snapshot.rest_alert : undefined)
      // The picture already held, told again: the card keeps its number, so a press that woke
      // the app still counts when JavaScript told its picture first.
      if (snapshot && !log.some((a) => a.session_id === next.session_id)) {
        let told = { ...next, seq: snapshot.seq, rev: snapshot.rev, ...(keptAlert && { rest_alert: keptAlert }) }
        // A rest that has run out, left out by the app when it starts: the card still shows it,
        // and the late "+15 s" that woke the app is for that card. Only the rest and what
        // follows from it may differ, and only in the first picture a process tells: an app that
        // is alive and ends the rest itself gets its card without the rest.
        const end = snapshot.rest?.ends_at
        if (first && !told.rest && end != null && end <= at) {
          told = { ...told, rest: snapshot.rest, stale_at: snapshot.stale_at, stale_label: snapshot.stale_label, stale_since: snapshot.stale_since }
        }
        if (sameJson(told, snapshot)) return
        // The answer to a press native has already drawn: the buttons still act on what they
        // acted on, so the next press counts even when this answer came only with it.
        if (answers && sameButtons(next, snapshot)) {
          snapshot = { ...next, seq: snapshot.seq, ...(keptAlert && { rest_alert: keptAlert }) }
          return
        }
      }
      seq += 1
      snapshot = { ...next, seq, ...(keptAlert && { rest_alert: keptAlert }) }
      // What was pressed after JavaScript read the log is neither lost nor undone on screen.
      for (const late of log) snapshot = patchSnapshot(snapshot, late)
      seq = snapshot.seq
    },
    endNow(): void {
      snapshot = null
      log = []
    },
    readActions: async () => [...log],
    publish: async (next: ActivitySnapshot, ackedSeq: number) => model.publishNow(next, ackedSeq),
    end: async () => model.endNow(),
    shownUnit: async () => snapshot?.weight_unit ?? '',
  }
  return model satisfies ActivityNative
}
