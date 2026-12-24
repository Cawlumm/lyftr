import ActivityKit
import ExpoModulesCore

public class WorkoutActivityModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LyftrWorkoutActivity")

    Function("isSupported") { () -> Bool in
      if #available(iOS 17.0, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled
      }
      return false
    }

    AsyncFunction("start") { (sessionId: String, title: String, detail: String, position: String, restEndsAtMs: Double?) -> Bool in
      guard #available(iOS 17.0, *) else { return false }
      let state = WorkoutActivityAttributes.ContentState(
        title: title, detail: detail, position: position,
        restEndsAt: restEndsAtMs.map { Date(timeIntervalSince1970: $0 / 1000) })
      for activity in Activity<WorkoutActivityAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
      _ = try Activity.request(
        attributes: WorkoutActivityAttributes(sessionId: sessionId),
        content: ActivityContent(state: state, staleDate: state.restEndsAt),
        pushType: nil)
      return true
    }

    AsyncFunction("update") { (title: String, detail: String, position: String, restEndsAtMs: Double?) in
      guard #available(iOS 17.0, *) else { return }
      let state = WorkoutActivityAttributes.ContentState(
        title: title, detail: detail, position: position,
        restEndsAt: restEndsAtMs.map { Date(timeIntervalSince1970: $0 / 1000) })
      for activity in Activity<WorkoutActivityAttributes>.activities {
        await activity.update(ActivityContent(state: state, staleDate: state.restEndsAt))
      }
    }

    AsyncFunction("end") {
      guard #available(iOS 17.0, *) else { return }
      for activity in Activity<WorkoutActivityAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
    }
  }
}
