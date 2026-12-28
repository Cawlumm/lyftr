import ActivityKit
import Foundation

// Kept byte for byte the same as modules/workout-activity/ios/WorkoutActivityAttributes.swift:
// the app and the extension each compile their own copy, and ActivityKit pairs them by the
// type's name and its coded shape. src/lib/workoutActivity.guard.test.ts holds the two together.
//
// Only what the pictures need travels here (ActivityKit allows 4 KB): the set in front, the rest,
// and the words. The sets after it stay in the app's own snapshot file.
public struct WorkoutActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    /// The count the buttons carry back, so a press on an old picture is known as one.
    public var seq: Int
    public var hasCurrent: Bool
    public var title: String
    public var detail: String
    public var position: String
    public var positionShort: String
    public var canLog: Bool
    /// Sets still to do when no set is in front: the app has to be opened to go on.
    public var moreToDo: Bool
    /// A tick can be taken back.
    public var canUndo: Bool
    public var restId: String?
    public var restEndsAt: Date?
    public var restStartsAt: Date?
    public var restPausedSeconds: Int?
    public var undoLabel: String
    public var doneLabel: String
    public var addRestLabel: String
    public var skipRestLabel: String
    public var restLabel: String
    public var restOverLabel: String
    public var pausedLabel: String
    public var nextLabel: String
    public var openToContinueLabel: String
    public var allDoneLabel: String
    /// The card's finished parts for the set in front. Absent from an app older than the design.
    public var face: Face?
    /// "Rest until {t}": the view puts the end of the rest in, as a time of day.
    public var restUntilLabel: String?
    public var openAppLabel: String?
    public var finishLabel: String?
    public var setsUnit: String?
    public var setsDone: String?
    /// "No set since 14:05": shown when the card has gone stale with no rest on it.
    public var staleLabel: String?
    /// The moment that sentence names, for its "{t}".
    public var staleSince: Date?
    /// The exercise's own figure, by name ("barbell-squat"): drawn where the extension holds the
    /// file `figure-<name>`, else the gear drawing stays.
    public var figure: String?
    /// A demo, on only where the build asks for it: the figure moves between its two poses.
    public var movingFigure: Bool?
    /// True in a build that leaves the draining rest line out (its own pictures need a still card).
    public var noRestLine: Bool?

    public struct Face: Codable, Hashable {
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

      public init(big: String, unit: String, small: String, short: String, under: String, side: String, next: String, done: String, marks: String, picture: String, speech: String) {
        self.big = big
        self.unit = unit
        self.small = small
        self.short = short
        self.under = under
        self.side = side
        self.next = next
        self.done = done
        self.marks = marks
        self.picture = picture
        self.speech = speech
      }
    }

    public init(
      seq: Int, hasCurrent: Bool, title: String, detail: String, position: String, positionShort: String,
      canLog: Bool, moreToDo: Bool, canUndo: Bool, restId: String?, restEndsAt: Date?, restStartsAt: Date?, restPausedSeconds: Int?,
      undoLabel: String, doneLabel: String, addRestLabel: String, skipRestLabel: String, restLabel: String, restOverLabel: String,
      pausedLabel: String, nextLabel: String, openToContinueLabel: String, allDoneLabel: String
    ) {
      self.seq = seq
      self.hasCurrent = hasCurrent
      self.title = title
      self.detail = detail
      self.position = position
      self.positionShort = positionShort
      self.canLog = canLog
      self.moreToDo = moreToDo
      self.canUndo = canUndo
      self.restId = restId
      self.restEndsAt = restEndsAt
      self.restStartsAt = restStartsAt
      self.restPausedSeconds = restPausedSeconds
      self.undoLabel = undoLabel
      self.doneLabel = doneLabel
      self.addRestLabel = addRestLabel
      self.skipRestLabel = skipRestLabel
      self.restLabel = restLabel
      self.restOverLabel = restOverLabel
      self.pausedLabel = pausedLabel
      self.nextLabel = nextLabel
      self.openToContinueLabel = openToContinueLabel
      self.allDoneLabel = allDoneLabel
    }
  }

  public var sessionId: String
  public var name: String
  public var startedAt: Date

  public init(sessionId: String, name: String, startedAt: Date) {
    self.sessionId = sessionId
    self.name = name
    self.startedAt = startedAt
  }
}
