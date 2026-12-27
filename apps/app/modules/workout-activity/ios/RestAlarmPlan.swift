import Foundation

/// The alert at the end of a rest, as the snapshot gives it. Pure: what the phone is asked to do
/// with it is in RestAlarm.swift. The snapshot's rest is the only clock; nothing here counts.
public struct RestAlarmPlan: Equatable, Sendable {
  /// Epoch milliseconds: the end of the rest.
  public var firesAt: Int64
  /// The only words: "Rest over", in the person's language. No second line.
  public var title: String
  /// With the phone's own sound; else a vibration only (a sound file that is silent).
  public var sound: Bool
  public var sessionId: String
}

public enum RestAlarmRule {
  /// One alert at a time, always under this name: setting it again moves it.
  public static let id = "lyftr.rest-end"
  /// An end nearer than this is not worth an alert, and the system refuses a date that has passed.
  public static let shortestMs: Int64 = 1000

  /// The alert the phone should hold for this snapshot, or nil for none: no workout, a finished
  /// one, no rest, a paused rest, a rest that has run out, or a person who wants none. A snapshot
  /// that names no choice gets the default, a vibration.
  public static func plan(for snapshot: ActivitySnapshot?, nowMs: Int64) -> RestAlarmPlan? {
    guard let s = snapshot, !s.finished, let rest = s.rest, let ends = rest.ends_at else { return nil }
    guard ends - nowMs >= shortestMs, s.rest_alert != "off" else { return nil }
    // The words are the app's, in the person's language.
    let title = s.labels.rest_over
    guard !title.isEmpty else { return nil }
    return RestAlarmPlan(firesAt: ends, title: title, sound: s.rest_alert == "sound", sessionId: s.session_id)
  }
}
