import Foundation

/// The alert at the end of a rest, as the snapshot gives it. Pure: what the phone is asked to do
/// with it is in RestAlarm.swift. The snapshot's rest is the only clock; nothing here counts.
public struct RestAlarmPlan: Equatable, Sendable {
  /// Epoch milliseconds: the end of the rest.
  public var firesAt: Int64
  public var title: String
  public var body: String
  public var sessionId: String
}

public enum RestAlarmRule {
  /// One alert at a time, always under this name: setting it again moves it.
  public static let id = "lyftr.rest-end"
  /// An end nearer than this is not worth an alert, and the system refuses a date that has passed.
  public static let shortestMs: Int64 = 1000

  /// The alert the phone should hold for this snapshot, or nil for none: no workout, a finished
  /// one, no rest, a paused rest, or a rest that has run out.
  public static func plan(for snapshot: ActivitySnapshot?, nowMs: Int64) -> RestAlarmPlan? {
    guard let s = snapshot, !s.finished, let rest = s.rest, let ends = rest.ends_at else { return nil }
    guard ends - nowMs >= shortestMs else { return nil }
    // The words are the app's, in the person's language: "Rest over", then the set in front.
    let title = s.labels.rest_over
    guard !title.isEmpty else { return nil }
    let body: String
    if let target = s.current {
      body = target.face?.speech ?? "\(target.title), \(target.position), \(target.detail)"
    } else {
      body = s.labels.all_done
    }
    return RestAlarmPlan(firesAt: ends, title: title, body: body, sessionId: s.session_id)
  }
}
