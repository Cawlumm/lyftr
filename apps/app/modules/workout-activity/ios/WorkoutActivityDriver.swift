import ActivityKit
import Foundation

// The only code that talks to ActivityKit. It draws whatever snapshot the store hands it: one
// activity for the running workout, none when there is none, and never a second one.
@available(iOS 17.0, *)
enum WorkoutActivityDriver {
  static func date(_ ms: Int64) -> Date { Date(timeIntervalSince1970: Double(ms) / 1000) }

  static func content(_ s: ActivitySnapshot) -> ActivityContent<WorkoutActivityAttributes.ContentState> {
    let target = s.current
    let ends = s.rest?.ends_at.map(date)
    var state = WorkoutActivityAttributes.ContentState(
      seq: s.drawnSeq, hasCurrent: target != nil, title: target?.title ?? s.name, detail: target?.detail ?? "",
      position: target?.position ?? "", positionShort: target?.position_short ?? "",
      canLog: target?.can_log ?? false, moreToDo: s.open_beyond > 0, canUndo: s.last_done != nil,
      restId: s.rest?.rest_id, restEndsAt: ends,
      restStartsAt: ends.map { $0.addingTimeInterval(-Double(s.rest?.duration_sec ?? 0)) },
      restPausedSeconds: s.rest?.paused_remaining_ms.map { Int(($0 + 999) / 1000) },
      undoLabel: s.labels.undo, doneLabel: s.labels.done, addRestLabel: s.labels.add_rest, skipRestLabel: s.labels.skip_rest,
      restLabel: s.labels.rest, restOverLabel: s.labels.rest_over, pausedLabel: s.labels.paused,
      nextLabel: s.labels.next, openToContinueLabel: s.labels.open_to_continue, allDoneLabel: s.labels.all_done)
    if let f = target?.face {
      state.face = .init(big: f.big, unit: f.unit, small: f.small, short: f.short, under: f.under, side: f.side, next: f.next, done: f.done, marks: f.marks, picture: f.picture, speech: f.speech)
    }
    state.restUntilLabel = s.labels.rest_until
    state.openAppLabel = s.labels.open_app
    state.finishLabel = s.labels.finish_in_app
    state.setsUnit = s.labels.sets_unit
    state.setsDone = s.sets_done
    state.staleLabel = s.stale_label
    state.staleSince = s.stale_since.map(date)
    state.figure = target?.face?.figure
    state.movingFigure = WorkoutActivityRemote.movingFigure ? true : nil
    state.noRestLine = WorkoutActivityRemote.restLine ? nil : true
    // Stale at the end of the rest: the picture turns to "rest over" by itself, with the app asleep.
    // Otherwise half an hour after the last thing that happened (the app says when), and at the
    // latest at the eight hours after which the system ends an activity anyway.
    let now = Int64(Date.now.timeIntervalSince1970 * 1000)
    return ActivityContent(state: state, staleDate: date(staleMoment(s, nowMs: now)))
  }

  static func draw(_ snapshot: ActivitySnapshot?) async {
    let running = Activity<WorkoutActivityAttributes>.activities
    guard let snapshot, !snapshot.finished else {
      for activity in running { await activity.end(nil, dismissalPolicy: .immediate) }
      return
    }
    var mine: Activity<WorkoutActivityAttributes>?
    for activity in running {
      if mine == nil, activity.attributes.sessionId == snapshot.session_id, activity.activityState == .active || activity.activityState == .stale {
        mine = activity
      } else {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
    }
    if let mine {
      await mine.update(content(snapshot))
      return
    }
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
    // Starting needs the app in front; from the background this throws and the next publish tries again.
    _ = try? Activity.request(
      attributes: WorkoutActivityAttributes(sessionId: snapshot.session_id, name: snapshot.name, startedAt: date(snapshot.started_at)),
      content: content(snapshot), pushType: nil)
  }
}
