import Foundation

// The snapshot and the action as JavaScript and native pass them: JSON with these keys. The
// TypeScript side is packages/shared/src/utils/activitySnapshot.ts. Nothing in this file, in
// SnapshotPatch.swift or in ActivityStore.swift may import ActivityKit or Expo: the three are also
// compiled alone, for macOS, by the tests in ../tests.

public struct ActivityTarget: Codable, Equatable, Sendable {
  public var set_uid: String
  public var title: String
  public var detail: String
  public var position: String
  public var position_short: String
  public var rest_after_sec: Int
  public var can_log: Bool
  /// How the card draws this set: finished words and names, read by no rule.
  public var face: ActivityFace?
}

public struct ActivityFace: Codable, Equatable, Sendable {
  public var big: String
  public var unit: String
  public var small: String
  public var short: String
  public var under: String
  public var side: String
  public var next: String
  public var done: String
  public var marks: String
  public var picture: String
  public var speech: String
  /// The exercise's own figure, by name; the card draws it where it holds the file.
  public var figure: String? = nil
}

public struct ActivityLastDone: Codable, Equatable, Sendable {
  public var log_id: String
  public var target: ActivityTarget
}

public struct ActivityRest: Codable, Equatable, Sendable {
  public var rest_id: String
  /// Epoch milliseconds; nil while paused.
  public var ends_at: Int64?
  public var duration_sec: Int
  public var after_set_uid: String
  public var paused_remaining_ms: Int64?
}

public struct ActivityLabels: Codable, Equatable, Sendable {
  public var undo: String
  public var done: String
  public var add_rest: String
  public var skip_rest: String
  public var rest: String
  public var rest_over: String
  public var paused: String
  public var next: String
  public var open_to_continue: String
  public var all_done: String
  public var rest_until: String?
  public var open_app: String?
  public var finish_in_app: String?
  public var sets_unit: String?
}

public struct ActivitySnapshot: Codable, Equatable, Sendable {
  public var schema: Int
  public var session_id: String
  public var rev: Int
  /// Goes up with every redraw. JavaScript does not send it: native counts.
  public var seq: Int?
  public var finished: Bool
  /// Epoch milliseconds.
  public var started_at: Int64
  public var name: String
  public var current: ActivityTarget?
  public var upcoming: [ActivityTarget]
  /// Sets still to do after the ones listed here.
  public var open_beyond: Int
  /// The latest tick and its set as it would stand in front again: what "undo" takes back.
  public var last_done: ActivityLastDone?
  public var rest: ActivityRest?
  public var rest_step_sec: Int
  public var labels: ActivityLabels
  /// Epoch ms after which the card no longer claims to be now, and what it says then.
  public var stale_at: Int64?
  public var stale_label: String?
  /// Epoch ms the label speaks of; the card writes it as a time of day where the label says "{t}".
  public var stale_since: Int64?
  public var sets_done: String?
  /// The unit the weights on the card are written in. Native formats nothing: it keeps this for
  /// a start of the app that does not know the unit yet, so that start redraws in the same one.
  public var weight_unit: String? = nil
  /// What the phone does at the end of a rest with the app away: "vibrate", "sound" or "off".
  /// The app leaves it out while it has not read the person's choice; the one held is then kept.
  public var rest_alert: String? = nil

  public var drawnSeq: Int { seq ?? 0 }
}

/// When the card stops being current, in epoch ms: the end of the rest, else the moment the app
/// named, else the eight hours after which the system ends an activity anyway. Never in the past:
/// a workout found again after hours is drawn first and goes stale a second later, so the system
/// is never handed a date that is already over.
public func staleMoment(_ s: ActivitySnapshot, nowMs: Int64) -> Int64 {
  let wanted = s.rest?.ends_at ?? s.stale_at ?? (s.started_at + 8 * 3600 * 1000)
  return max(wanted, nowMs + 1000)
}

public struct RemoteAction: Codable, Equatable, Sendable {
  public var id: String
  public var seq: Int
  public var kind: String
  public var session_id: String
  public var set_uid: String?
  public var rest_id: String?
  public var delta_sec: Int?
  public var log_id: String?
  public var base_rev: Int
  /// Epoch milliseconds.
  public var at: Int64
  /// "More rest" only: the rest as it was at the press (its end in epoch milliseconds, its
  /// length), so the app can count from it even when it has dropped that rest since.
  public var rest_ends_at: Int64? = nil
  public var rest_duration_sec: Int? = nil

  public static let setDone = "set_done"
  public static let restAdd = "rest_add"
  public static let restSkip = "rest_skip"
  public static let undo = "undo"

  /// How many sets native keeps behind the one in front (SNAPSHOT_UPCOMING in the TypeScript).
  public static let upcomingKept = 8
}
