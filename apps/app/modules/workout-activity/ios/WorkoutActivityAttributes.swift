import ActivityKit
import Foundation

// Kept byte for byte the same as modules/workout-activity/ios/WorkoutActivityAttributes.swift:
// the app and the extension each compile their own copy, and ActivityKit pairs them by the
// type's name and its coded shape. src/lib/workoutActivity.guard.test.ts holds the two together.
public struct WorkoutActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    public var title: String
    public var detail: String
    public var position: String
    public var restEndsAt: Date?

    public init(title: String, detail: String, position: String, restEndsAt: Date?) {
      self.title = title
      self.detail = detail
      self.position = position
      self.restEndsAt = restEndsAt
    }
  }

  public var sessionId: String

  public init(sessionId: String) {
    self.sessionId = sessionId
  }
}
