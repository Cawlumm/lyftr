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
      next.rest = done.rest_after_sec > 0
        ? ActivityRest(
          rest_id: restId(after: action.id), ends_at: action.at + Int64(done.rest_after_sec) * 1000,
          duration_sec: done.rest_after_sec, after_set_uid: done.set_uid, paused_remaining_ms: nil)
        : nil
      return next
    }
    guard let rest = snapshot.rest, rest.rest_id == action.rest_id, !restIsOver(rest, at: action.at) else { return next }
    if action.kind == RemoteAction.restSkip {
      next.rest = nil
    } else if action.kind == RemoteAction.restAdd {
      next.rest = adjusted(rest, by: action.delta_sec ?? 0, now: action.at)
    }
    return next
  }
}
