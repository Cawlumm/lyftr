import ActivityKit
import ExpoModulesCore
import UIKit

public class WorkoutActivityModule: Module {
  private var observer: NSObjectProtocol?
  private var opened: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("LyftrWorkoutActivity")

    Events("onRemoteAction")

    // Opening the app answers a delivered "Rest over": it leaves the screen, as it does for a
    // press on the card and a tick (RestAlarm.sync). The same call sets the alert for a rest
    // that is running if the person has just allowed alerts in the phone's settings.
    OnCreate {
      self.opened = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { _ in
        Task { await WorkoutActivityRemote.syncAlarm(await WorkoutActivityRemote.store.current()) }
      }
    }

    OnDestroy {
      if let opened = self.opened { NotificationCenter.default.removeObserver(opened) }
      self.opened = nil
    }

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

    // "undetermined", "granted" or "denied": whether the phone may alert at the end of a rest.
    AsyncFunction("alertPermission") { () -> String in
      await RestAlarm.permission()
    }

    // The system's question, asked only from the app's own "Turn on". A yes sets the alert for
    // a rest that is already running.
    AsyncFunction("askAlertPermission") { () -> Bool in
      let yes = await RestAlarm.ask()
      if yes { await WorkoutActivityRemote.syncAlarm(await WorkoutActivityRemote.store.current()) }
      return yes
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
