import ActivityKit
import ExpoModulesCore

public class WorkoutActivityModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("LyftrWorkoutActivity")

    Events("onRemoteAction")

    OnStartObserving {
      self.observer = NotificationCenter.default.addObserver(forName: WorkoutActivityRemote.pressed, object: nil, queue: nil) { [weak self] _ in
        self?.sendEvent("onRemoteAction", [:])
      }
    }

    OnStopObserving {
      if let observer = self.observer { NotificationCenter.default.removeObserver(observer) }
      self.observer = nil
    }

    Function("isSupported") { () -> Bool in
      if #available(iOS 17.0, *) { return true }
      return false
    }

    Function("activitiesEnabled") { () -> Bool in
      if #available(iOS 17.0, *) { return ActivityAuthorizationInfo().areActivitiesEnabled }
      return false
    }

    // The log as a JSON array of actions.
    AsyncFunction("readActions") { () -> String in
      let actions = await WorkoutActivityRemote.store.actions()
      let data = (try? JSONEncoder().encode(actions)) ?? Data("[]".utf8)
      return String(decoding: data, as: UTF8.self)
    }

    // True when a press came in after JavaScript read the log: read it again.
    AsyncFunction("publish") { (snapshotJson: String, ackedSeq: Int) -> Bool in
      let snapshot = try JSONDecoder().decode(ActivitySnapshot.self, from: Data(snapshotJson.utf8))
      return await WorkoutActivityRemote.store.publish(snapshot, ackedSeq: ackedSeq)
    }

    AsyncFunction("end") {
      await WorkoutActivityRemote.store.end()
    }
  }
}
