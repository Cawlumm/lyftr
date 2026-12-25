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
      let waiting = await WorkoutActivityRemote.store.publish(snapshot, ackedSeq: ackedSeq)
      // The first rest seen running in the app is where the person is asked whether the end of
      // a rest may alert them. A yes sets the alert for the rest that is on. Not awaited: the
      // app must not stand still while the question is open.
      Task {
        if await RestAlarm.askAtFirstRest(await WorkoutActivityRemote.store.current()) {
          await WorkoutActivityRemote.syncAlarm(await WorkoutActivityRemote.store.current())
        }
      }
      return waiting
    }

    // The unit of the card now shown, for a start that has not read the settings yet.
    AsyncFunction("shownUnit") { () -> String in
      await WorkoutActivityRemote.store.current()?.weight_unit ?? ""
    }

    AsyncFunction("end") {
      await WorkoutActivityRemote.store.end()
    }
  }
}
