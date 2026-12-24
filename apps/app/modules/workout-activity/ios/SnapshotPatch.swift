import Foundation

// What a press does to the snapshot before JavaScript has seen it. The same rule as patchSnapshot
// in packages/shared/src/utils/activitySnapshot.ts; remoteActions.fixtures.json is run through both.
public enum SnapshotPatch {
  public static func actionId(sessionId: String, renderSeq: Int, kind: String) -> String {
    "\(sessionId):\(renderSeq):\(kind)"
  }

  public static func restId(after actionId: String) -> String {
    "\(actionId):rest"
  }

  public static func restIsOver(_ rest: ActivityRest, at: Int64) -> Bool {
    if let ends = rest.ends_at { return ends <= at }
    return false
  }

  public static func adjusted(_ rest: ActivityRest, by deltaSec: Int, now: Int64) -> ActivityRest {
    var next = rest
    next.duration_sec = max(1, rest.duration_sec + deltaSec)
    if let paused = rest.paused_remaining_ms {
      let left = paused + Int64(deltaSec) * 1000
      if left <= 0 {
        next.paused_remaining_ms = nil
        next.ends_at = now
      } else {
        next.paused_remaining_ms = left
      }
      return next
    }
    guard let ends = rest.ends_at else { return rest }
    next.ends_at = max(now, ends + Int64(deltaSec) * 1000)
    return next
  }

  public static func apply(_ action: RemoteAction, to snapshot: ActivitySnapshot) -> ActivitySnapshot {
    var next = snapshot
    next.seq = snapshot.drawnSeq + 1
    if action.kind == RemoteAction.setDone {
      guard let done = snapshot.current, done.set_uid == action.set_uid else { return next }
      next.current = snapshot.upcoming.first
      next.upcoming = Array(snapshot.upcoming.dropFirst())
      next.last_done = ActivityLastDone(log_id: action.id, target: done)
      next.rest = done.rest_after_sec > 0
        ? ActivityRest(
          rest_id: restId(after: action.id), ends_at: action.at + Int64(done.rest_after_sec) * 1000,
          duration_sec: done.rest_after_sec, after_set_uid: done.set_uid, paused_remaining_ms: nil)
        : nil
      return next
    }
    if action.kind == RemoteAction.undo {
      guard let last = snapshot.last_done, last.log_id == action.log_id else { return next }
      let behind = (snapshot.current.map { [$0] } ?? []) + snapshot.upcoming
      next.current = last.target
      next.upcoming = Array(behind.prefix(RemoteAction.upcomingKept))
      next.open_beyond = snapshot.open_beyond + max(0, behind.count - RemoteAction.upcomingKept)
      next.last_done = nil
      // The rest that tick started goes with it; one that follows another set stays.
      if let rest = snapshot.rest, rest.after_set_uid == last.target.set_uid { next.rest = nil }
      return next
    }
    // "More rest" and "skip": restAfterPress in packages/shared/src/utils/remoteActions.ts is the
    // same rule. The buttons stay on the card after the rest has run out, until something redraws
    // it, so they mean something on both sides of the end.
    guard action.kind == RemoteAction.restAdd || action.kind == RemoteAction.restSkip else { return next }
    // A press for another rest than the one that is on changes nothing.
    if let rest = snapshot.rest, rest.rest_id != action.rest_id { return next }
    if action.kind == RemoteAction.restSkip {
      next.rest = nil
      return next
    }
    guard let restId = action.rest_id else { return next }
    let delta = action.delta_sec ?? 0
    // The set the rest follows. With no rest on (the app drops one that has run out) the press
    // names it, and it counts only if that set is the latest tick.
    var follows = snapshot.rest?.after_set_uid
    if snapshot.rest == nil, let named = action.set_uid, named == snapshot.last_done?.target.set_uid { follows = named }
    guard let after = follows else { return next }
    // The rest as it was at the press: the one that is on, else the one the press wrote down.
    var was = snapshot.rest
    if was == nil, let ends = action.rest_ends_at, let length = action.rest_duration_sec {
      was = ActivityRest(rest_id: restId, ends_at: ends, duration_sec: length, after_set_uid: after, paused_remaining_ms: nil)
    }
    if let rest = was, !restIsOver(rest, at: action.at) {
      next.rest = adjusted(rest, by: delta, now: action.at)
      return next
    }
    // Run out: more rest starts one of that length from the press.
    guard delta > 0 else { return next }
    next.rest = ActivityRest(
      rest_id: restId, ends_at: action.at + Int64(delta) * 1000, duration_sec: delta, after_set_uid: after, paused_remaining_ms: nil)
    return next
  }
}
